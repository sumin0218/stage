import type { ClubRole } from "./api";

// Names of roles as the studio shows them (docs/domain/glossary.md).
export const clubRoles: Record<ClubRole, string> = { ADMIN: "동아리 관리자", MEMBER: "구성원" };
