"use server";

import { revalidatePath } from "next/cache";
import { callApi, type StudioShow, type TicketType } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { fromLocalInput } from "../../../../../lib/datetime";
import { commonFailure, unexpected } from "../../../../../lib/messages";

// What the three steps hold (D40). Times are the local inputs, Korea time.
export interface Draft {
  name: string;
  slug: string;
  venueName: string;
  venueLocation: string;
  startsAt: string;
  endsAt: string;
  ticketingMode: "FREE_GENERAL_ADMISSION" | "NONE";
  capacity: string;
  bookingOpensAt: string;
}

export type Step = 1 | 2 | 3;

// href: the draft was made. Otherwise the error, the fields it names, and the step that holds them.
export interface DraftResult {
  href?: string;
  error?: string;
  fields?: Record<string, string>;
  step?: Step;
}

const fieldNames: Record<string, string> = {
  name: "공연 이름을 100자까지 적어 주세요.",
  slug: "영문 소문자와 숫자를 하이픈(-)으로 이어 60자까지 적어 주세요.",
  venueName: "공연장 이름을 100자까지 적어 주세요.",
  venueLocation: "상세 주소를 100자까지 적어 주세요.",
  startsAt: "시작 예정 시각을 확인해 주세요.",
  endsAt: "종료 예정 시각은 시작 이후로 입력해 주세요.",
  ticketingMode: "예매 방식을 골라 주세요.",
};
const stepOf: Record<string, Step> = {
  name: 1, slug: 1, venueName: 2, venueLocation: 2, startsAt: 2, endsAt: 2, ticketingMode: 3,
};
const ticketTypes: TicketType[] = ["GENERAL", "PERFORMER_INVITE", "GUEST_INVITE", "WALK_IN"];

// UC-04 and D40: 초안 저장 makes the draft show, the president as its lead (D9), then for a free show the
// capacity and the booking open time as its inventory (UC-08). The whole capacity goes to 일반 예매 to begin
// with; the booking settings (S129) divide it. When that second save fails the draft stays, and its
// booking item on the overview (S115) shows what is left.
export async function saveDraft(clubId: string, draft: Draft): Promise<DraftResult> {
  const token = await requireToken();
  const body = {
    // Slugs are lowercase only; a slug typed with capitals or spaces around it means the same name.
    slug: draft.slug.trim().toLowerCase(),
    name: draft.name.trim(),
    ticketingMode: draft.ticketingMode,
    startsAt: fromLocalInput(draft.startsAt) ?? undefined,
    endsAt: fromLocalInput(draft.endsAt) ?? undefined,
    venueName: draft.venueName.trim() || undefined,
    venueLocation: draft.venueLocation.trim() || undefined,
  };
  const result = await callApi<StudioShow>("POST", `/studio/clubs/${encodeURIComponent(clubId)}/shows`, { token, body });
  if (result.ok) {
    const show = result.data;
    const capacity = Number(draft.capacity.trim() || "0");
    const opens = fromLocalInput(draft.bookingOpensAt);
    if (draft.ticketingMode === "FREE_GENERAL_ADMISSION" && (capacity > 0 || opens)) {
      const inventory = {
        capacity,
        bookingOpensAt: opens,
        allocations: ticketTypes.map((ticketType) => ({ ticketType, allocation: ticketType === "GENERAL" ? capacity : 0 })),
        inviteQuotas: [],
      };
      const saved = await callApi("PUT", `/studio/shows/${encodeURIComponent(show.showId)}/inventory`, { token, body: inventory });
      leaveIfSignedOut(saved);
    }
    revalidatePath("/");
    revalidatePath(`/clubs/${encodeURIComponent(clubId)}`);
    return { href: `/shows/${encodeURIComponent(show.showId)}` };
  }
  leaveIfSignedOut(result);
  switch (result.problem.code) {
    case "ALREADY_EXISTS":
      return { error: "이 동아리에 같은 주소의 공연이 있습니다.", fields: { slug: "다른 주소를 정해 주세요." }, step: 1 };
    case "FORBIDDEN":
      return { error: "동아리 대표만 공연을 만들 수 있습니다. 그 사이 대표를 넘겼을 수 있습니다." };
    case "NOT_FOUND":
      return { error: "동아리를 찾을 수 없습니다." };
    default: {
      const failure = commonFailure(result, fieldNames) ?? unexpected();
      const steps = Object.keys(failure.fields ?? {}).map((field) => stepOf[field]).filter(Boolean);
      return { error: failure.error, fields: failure.fields, step: steps.length ? (Math.min(...steps) as Step) : undefined };
    }
  }
}
