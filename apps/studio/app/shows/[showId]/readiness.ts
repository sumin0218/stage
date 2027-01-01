import type { Inventory, StudioShow } from "../../../lib/api";
import { frameSpan } from "../../../lib/datetime";
import { bookingSummary } from "./data";

type ServerKey = StudioShow["readiness"]["items"][number]["key"];

export interface ReadyItem {
  key: "basic" | "when" | "intro" | "guide" | "booking";
  label: string;
  done: boolean;
  detail: string;
  // Where the input is. None when the account cannot set it (the inventory is the officers', UC-08).
  href?: string;
}

const serverKeys: Record<ReadyItem["key"], ServerKey> = {
  basic: "BASIC",
  when: "SCHEDULE",
  intro: "DESCRIPTION",
  guide: "GUIDE",
  booking: "BOOKING",
};

// The publish conditions (R58) item by item, as the server judges them in the show's readiness (D41):
// whether an item is done comes from there, and the studio adds the words and where each is set. The
// server also knows the booking of a lead who may not read the inventory (UC-08), so every item counts
// for everyone; the booking one has no link for a lead who is not an officer.
export function readiness(
  show: StudioShow, inventory: Inventory | "none" | undefined, href: string, officer: boolean,
): ReadyItem[] {
  const page = `${href}/show-page`;
  const done = new Map(show.readiness.items.map((item) => [item.key, item.done]));
  const isDone = (key: ReadyItem["key"]) => done.get(serverKeys[key]) ?? false;
  const booked = isDone("booking");
  const items: ReadyItem[] = [
    {
      key: "basic",
      label: "공연 기본 정보",
      done: isDone("basic"),
      detail: `${show.name} · 주소 ${show.slug}`,
      href: `${page}#basic`,
    },
    {
      key: "when",
      label: "장소·일시",
      done: isDone("when"),
      detail: isDone("when") && show.startsAt ? `${frameSpan(show.startsAt, show.endsAt)} · ${show.venueName}` : "공연 일시와 공연장",
      href: `${page}#when`,
    },
    {
      key: "intro",
      label: "공연 소개",
      done: isDone("intro"),
      detail: show.description?.trim() || "팸플릿에 보이는 공연 소개 글",
      href: `${page}#intro`,
    },
    {
      key: "guide",
      label: "안내·유의사항",
      done: isDone("guide"),
      detail: isDone("guide") ? "오시는 길 안내와 유의사항을 적었습니다" : "오시는 길 안내와 관람 유의사항",
      href: `${page}#guide`,
    },
  ];
  if (show.ticketingMode !== "FREE_GENERAL_ADMISSION") {
    items.push({ key: "booking", label: "예매 준비", done: booked, detail: "티켓 없는 공연", href: `${href}/booking/settings` });
  } else if (!officer) {
    items.push({
      key: "booking",
      label: "예매 준비",
      done: booked,
      detail: booked ? "임원진이 정원과 예매 오픈 시각을 정했습니다" : "정원과 예매 오픈 시각 · 임원진이 정합니다",
    });
  } else {
    items.push({
      key: "booking",
      label: "예매 준비",
      done: booked,
      detail: booked
        ? inventory && inventory !== "none" ? bookingSummary(inventory) : "정원과 예매 오픈 시각을 정했습니다"
        : "정원과 예매 오픈 시각",
      href: `${href}/booking/settings#alloc`,
    });
  }
  return items;
}

const labels: Record<ServerKey, string> = {
  BASIC: "공연 기본 정보",
  SCHEDULE: "장소·일시",
  DESCRIPTION: "공연 소개",
  GUIDE: "안내·유의사항",
  BOOKING: "예매 준비",
};

// The items a refused publish names, in the order of the list, from the fields the server sent back.
export function missingItems(missingFields: readonly string[]): string[] {
  const of: Record<string, ServerKey> = {
    startsAt: "SCHEDULE",
    endsAt: "SCHEDULE",
    venueName: "SCHEDULE",
    description: "DESCRIPTION",
    venueGuide: "GUIDE",
    notice: "GUIDE",
    capacity: "BOOKING",
    bookingOpensAt: "BOOKING",
  };
  const keys = new Set(missingFields.map((field) => of[field]).filter(Boolean));
  return (Object.keys(labels) as ServerKey[]).filter((key) => keys.has(key)).map((key) => labels[key]);
}
