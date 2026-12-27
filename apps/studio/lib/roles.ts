import type { ClubRole } from "./api";

// When rights are talked about, 임원진 includes the president (docs/domain/glossary.md). The page
// uses these to choose what to draw; the API checks the role again on every request.
export function isOfficer(role: ClubRole | undefined): boolean {
  return role === "PRESIDENT" || role === "OFFICER";
}
