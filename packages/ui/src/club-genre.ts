// 동아리 장르 (D34, ClubGenre in docs/domain/glossary.md and openapi.yaml), in the order the screens list
// them. A show has no genre of its own and shows its club's.
export const clubGenres = ["HIP_HOP", "BAND", "DANCE", "CLASSICAL", "THEATER", "MUSICAL", "VOCAL_CHOIR", "TRADITIONAL"] as const;
export type ClubGenre = (typeof clubGenres)[number];

export const clubGenreNames: Record<ClubGenre, string> = {
  HIP_HOP: "힙합",
  BAND: "밴드",
  DANCE: "댄스",
  CLASSICAL: "클래식",
  THEATER: "연극",
  MUSICAL: "뮤지컬",
  VOCAL_CHOIR: "보컬·합창",
  TRADITIONAL: "전통예술",
};
