import type { Inventory, StudioShow } from "../../../lib/api";
import { frameSpan } from "../../../lib/datetime";
import { bookingSummary } from "./data";

export interface ReadyItem {
  key: "basic" | "when" | "intro" | "guide" | "booking";
  label: string;
  done: boolean;
  detail: string;
  // Where the input is. None when the account cannot set it (the inventory is the officers', UC-08).
  href?: string;
}

// The publish conditions as the studio checks them before the server does (glossary, 공개 조건):
// the name and address, a schedule that starts before it ends and a venue, the description, the
// guide and the notice, and for a free show the capacity and the booking open time. Until #167 the
// server checks only the schedule and the venue, so the page keeps the publish button off until all
// are in. Only officers read the inventory (UC-08): for anyone else the booking item does not count. For
// an officer an undefined inventory is one that failed to load, and the item stays open and counts, so
// publishing waits until the booking is known.
export function readiness(
  show: StudioShow, inventory: Inventory | "none" | undefined, href: string, officer: boolean,
): ReadyItem[] {
  const page = `${href}/show-page`;
  const free = show.ticketingMode === "FREE_GENERAL_ADMISSION";
  const scheduled = Boolean(show.startsAt && show.endsAt && show.venueName);
  const items: ReadyItem[] = [
    {
      key: "basic",
      label: "공연 기본 정보",
      done: Boolean(show.name && show.slug),
      detail: `${show.name} · 주소 ${show.slug}`,
      href: `${page}#basic`,
    },
    {
      key: "when",
      label: "장소·일시",
      done: scheduled,
      detail: scheduled ? `${frameSpan(show.startsAt!, show.endsAt)} · ${show.venueName}` : "공연 일시와 공연장",
      href: `${page}#when`,
    },
    {
      key: "intro",
      label: "공연 소개",
      done: Boolean(show.description?.trim()),
      detail: show.description?.trim() || "팸플릿에 보이는 공연 소개 글",
      href: `${page}#intro`,
    },
    {
      key: "guide",
      label: "안내·유의사항",
      done: Boolean(show.venueGuide?.trim() && show.notice?.trim()),
      detail: show.venueGuide?.trim() && show.notice?.trim() ? "오시는 길 안내와 유의사항을 적었습니다" : "오시는 길 안내와 관람 유의사항",
      href: `${page}#guide`,
    },
  ];
  if (!free) {
    items.push({ key: "booking", label: "예매 준비", done: true, detail: "티켓 없는 공연", href: `${href}/booking/settings` });
  } else if (!officer) {
    items.push({ key: "booking", label: "예매 준비", done: false, detail: "정원과 예매 오픈 시각 · 임원진이 정합니다" });
  } else if (inventory === undefined) {
    items.push({
      key: "booking",
      label: "예매 준비",
      done: false,
      detail: "예매 설정을 불러오지 못했습니다. 잠시 뒤 다시 확인해 주세요.",
      href: `${href}/booking/settings#alloc`,
    });
  } else {
    const set = inventory !== "none" && inventory.capacity > 0 && Boolean(inventory.bookingOpensAt);
    items.push({
      key: "booking",
      label: "예매 준비",
      done: set,
      detail: set ? bookingSummary(inventory) : "정원과 예매 오픈 시각",
      href: `${href}/booking/settings#alloc`,
    });
  }
  return items;
}

// The items that count: an item the account cannot set or see is left to those who can.
export const counted = (items: ReadyItem[]) => items.filter((item) => item.href !== undefined);
