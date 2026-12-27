import type { ClubRole, ShowRole, ShowStatus, TicketingMode } from "./api";

// Names of roles, states and modes as the studio shows them (docs/domain/glossary.md).
export const clubRoles: Record<ClubRole, string> = { ADMIN: "동아리 관리자", MEMBER: "구성원" };

export const showRoles: Record<ShowRole, string> = {
  LEAD: "대표 운영진",
  STAGE_MANAGER: "무대 담당",
  DOOR_STAFF: "입장 담당",
};

export const showStatuses: Record<ShowStatus, string> = { DRAFT: "작성 중", PUBLISHED: "게시", ENDED: "종료" };

export const ticketingModes: Record<TicketingMode, { name: string; hint: string }> = {
  FREE_GENERAL_ADMISSION: {
    name: "무료 자유석 공연",
    hint: "관객이 이메일 인증을 거쳐 티켓을 받고, 입구에서 검표해요.",
  },
  NONE: {
    name: "예매 없는 공연",
    hint: "티켓과 검표 없이 공연 페이지, 출연자 페이지, 실시간 진행만 써요.",
  },
};
