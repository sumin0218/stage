import type { ClubApplicationStatus, ClubRole, ShowRole, ShowStatus, TicketingMode } from "./api";
import { isOfficer } from "./roles";

// Names of roles, states and modes as the studio shows them (docs/domain/glossary.md).
export const clubRoles: Record<ClubRole, string> = { PRESIDENT: "대표", OFFICER: "임원진", MEMBER: "부원" };

export const showRoles: Record<ShowRole, string> = { LEAD: "공연 대표", STAFF: "스태프", ARTIST: "아티스트" };

// The show roles a card names. An officer is staff in every show of its club (D48), so that role goes
// unsaid and the club role stands for it when nothing else is left.
export function rolesToName(roles: readonly ShowRole[], clubRole: ClubRole | undefined): ShowRole[] {
  return isOfficer(clubRole) ? roles.filter((role) => role !== "STAFF") : [...roles];
}

// ENDED is not a stored status: a published show past its end (phase ENDED) shows it instead.
export const showStatuses: Record<ShowStatus | "ENDED", string> = { DRAFT: "작성 중", PUBLISHED: "공개", ENDED: "종료" };

export const applicationStatuses: Record<ClubApplicationStatus, string> = { PENDING: "대기", APPROVED: "승인", REJECTED: "반려" };

// short is the name on a show card, where the space is half a row.
export const ticketingModes: Record<TicketingMode, { name: string; short: string; hint: string }> = {
  FREE_GENERAL_ADMISSION: {
    name: "무료 티켓 공연",
    short: "무료 티켓",
    hint: "관객이 이메일 인증을 거쳐 무료 티켓을 받고, 입구에서 검표해요. 좌석은 자유석이에요.",
  },
  NONE: {
    name: "티켓 없는 공연",
    short: "티켓 없음",
    hint: "티켓과 검표 없이 공연 페이지, 출연자 페이지, 실시간 진행만 써요.",
  },
};
