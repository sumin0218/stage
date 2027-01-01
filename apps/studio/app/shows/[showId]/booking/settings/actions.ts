"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { callApi, type Inventory, type StudioShow, type TicketingMode, type TicketType } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { fromLocalInput } from "../../../../../lib/datetime";
import { commonFailure, text, unexpected, type FormState } from "../../../../../lib/messages";

const ticketTypes: TicketType[] = ["GENERAL", "PERFORMER_INVITE", "GUEST_INVITE", "WALK_IN"];
const typeNames: Record<TicketType, string> = {
  GENERAL: "일반 예매",
  PERFORMER_INVITE: "출연자 초대",
  GUEST_INVITE: "관계자 초대",
  WALK_IN: "현장 입장",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const count = (form: FormData, name: string) => {
  const value = text(form, name).trim();
  return /^\d{1,6}$/.test(value) ? Number(value) : NaN;
};

const fieldNames = {
  capacity: "정원을 0 이상의 숫자로 적어 주세요.",
  bookingOpensAt: "예매 오픈 시각을 확인해 주세요.",
};

function redraw(showId: string) {
  revalidatePath(`/shows/${encodeURIComponent(showId)}`, "layout");
  revalidatePath("/");
}

// UC-08: an officer sets the capacity, the four allocations, the invite limits and the booking open time
// at once (S129, R22–R24). The page asks for allocations that add up to the capacity, as the mockup does;
// the API checks the sums, the usage and the lineup again under its locks. A draft may also turn into a
// show without tickets, which has no inventory (D19), and back into a free show: the mode changes first,
// then the inventory is saved.
export async function saveBooking(
  showId: string, published: boolean, savedMode: TicketingMode, _previous: FormState, form: FormData,
): Promise<FormState> {
  const token = await requireToken();
  const path = `/studio/shows/${encodeURIComponent(showId)}`;
  const values = Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string")) as Record<string, string>;

  // Changes the booking way of a draft; undefined when it changed.
  const changeMode = async (ticketingMode: TicketingMode): Promise<FormState | undefined> => {
    const result = await callApi<StudioShow>("PATCH", path, { token, body: { ticketingMode } });
    if (result.ok) return undefined;
    leaveIfSignedOut(result);
    if (result.problem.code === "TICKETING_MODE_LOCKED") {
      redraw(showId);
      return { error: "공개한 뒤에는 예매 방식을 바꿀 수 없습니다.", values };
    }
    return { ...(commonFailure(result, {}) ?? unexpected()), values };
  };

  if (!published && text(form, "mode") === "NONE") {
    const failed = await changeMode("NONE");
    if (failed) return failed;
    redraw(showId);
    redirect(`/shows/${encodeURIComponent(showId)}`);
  }

  const capacity = count(form, "capacity");
  const allocations = ticketTypes.map((ticketType) => ({ ticketType, allocation: count(form, `allocation.${ticketType}`) }));
  const inviteQuotas = form.getAll("artistId")
    .map((value) => String(value))
    .filter((artistId) => uuid.test(artistId))
    .map((artistId) => ({ artistId, quota: count(form, `quota.${artistId}`) }));
  const opens = text(form, "bookingOpensAt");
  const bad: Record<string, string> = {};
  if (Number.isNaN(capacity)) bad.capacity = fieldNames.capacity;
  for (const { ticketType, allocation } of allocations) {
    if (Number.isNaN(allocation)) bad[`allocation.${ticketType}`] = `${typeNames[ticketType]}을 0 이상의 숫자로 적어 주세요.`;
  }
  for (const { artistId, quota } of inviteQuotas) {
    if (Number.isNaN(quota)) bad[`quota.${artistId}`] = "한도를 0 이상의 숫자로 적어 주세요.";
  }
  if (Object.keys(bad).length) return { error: "입력한 내용을 확인해 주세요.", fields: bad, values };
  const sum = allocations.reduce((total, row) => total + row.allocation, 0);
  const performer = allocations.find((row) => row.ticketType === "PERFORMER_INVITE")!.allocation;
  const quotas = inviteQuotas.reduce((total, row) => total + row.quota, 0);
  if (sum !== capacity || quotas > performer) return { error: "배정 합계와 출연자 한도를 확인해 주세요.", values };
  if (!published && savedMode === "NONE") {
    const failed = await changeMode("FREE_GENERAL_ADMISSION");
    if (failed) return failed;
    redraw(showId);
  }

  const body = { capacity, bookingOpensAt: fromLocalInput(opens), allocations, inviteQuotas };
  const result = await callApi<Inventory>("PUT", `${path}/inventory`, { token, body });
  if (result.ok) {
    redraw(showId);
    if (!published) redirect(`/shows/${encodeURIComponent(showId)}`);
    return { done: "예매 설정을 저장했습니다.", values };
  }
  leaveIfSignedOut(result);
  const problem = result.problem;
  switch (problem.code) {
    case "CAPACITY_EXCEEDED":
      return { error: "배정량의 합이 정원을 넘습니다.", values };
    case "INVITE_QUOTA_OVER_ALLOCATION":
      return { error: "출연자별 한도의 합이 출연자 초대 배정을 넘습니다.", values };
    case "ALLOCATION_BELOW_USAGE": {
      const type = ticketTypes.find((ticketType) => ticketType === problem.ticketType);
      const name = type ? typeNames[type] : "배정량";
      return {
        error: `${name}은 이미 발급하거나 확보한 ${problem.minimum ?? ""}장보다 적게 정할 수 없습니다.`,
        fields: type ? { [`allocation.${type}`]: `${problem.minimum ?? 0} 이상으로 정해 주세요.` } : {},
        values,
      };
    }
    case "REFERENCE_NOT_FOUND":
      redraw(showId);
      return { error: "라인업에 없는 출연자가 있습니다. 화면을 새로 고쳐 주세요.", values };
    case "TICKETING_DISABLED":
      redraw(showId);
      return { error: "티켓 없는 공연에는 예매 설정이 없습니다.", values };
    case "PUBLISH_REQUIREMENTS_MISSING": {
      // R58: a published show keeps a capacity and a booking opening.
      const missing = problem.missingFields ?? [];
      return {
        error: "공개한 공연은 정원과 예매 오픈 시각을 비울 수 없습니다.",
        fields: {
          ...(missing.includes("capacity") ? { capacity: "정원을 1명 이상으로 정해 주세요." } : {}),
          ...(missing.includes("bookingOpensAt") ? { bookingOpensAt: "예매 오픈 시각을 정해 주세요." } : {}),
        },
        values,
      };
    }
    case "INVALID_SHOW_STATUS":
      redraw(showId);
      return { error: "종료된 공연은 바꿀 수 없습니다.", values };
    case "FORBIDDEN":
      redraw(showId);
      return { error: "예매 설정은 임원진만 바꿀 수 있습니다. 그 사이 역할이 바뀌었을 수 있습니다.", values };
    case "NOT_FOUND":
      return { error: "공연을 찾을 수 없습니다.", values };
    default:
      return { ...(commonFailure(result, fieldNames) ?? unexpected()), values };
  }
}
