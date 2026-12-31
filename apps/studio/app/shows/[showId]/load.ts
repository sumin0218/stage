import { notFound } from "next/navigation";
import { cache } from "react";
import { callApi, type Me, type MyClub, type ShowRole, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { isOfficer } from "../../../lib/roles";

export interface ShowContext {
  token: string;
  show: StudioShow;
  me: Me | undefined;
  club: MyClub | undefined;
  roles: ShowRole[];
  officer: boolean;
  // The lead and the officers change the show page and publish (UC-04, UC-07). The API checks again.
  canEdit: boolean;
  ended: boolean;
  published: boolean;
  free: boolean;
  href: string;
}

export type ShowLoad = { ok: true; context: ShowContext } | { ok: false; forbidden: boolean; me: Me | undefined };

// The show and the account for every page of the show frame (D53), read once per request. Roles come
// from /studio/me to choose what to draw; the API checks them again on every request.
export const loadShow = cache(async (showId: string): Promise<ShowLoad> => {
  const token = await requireToken();
  const [show, me] = await Promise.all([
    callApi<StudioShow>("GET", `/studio/shows/${encodeURIComponent(showId)}`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  for (const result of [show, me]) leaveIfSignedOut(result);
  const account = me.ok ? me.data : undefined;
  if (!show.ok) {
    if (show.problem.code === "NOT_FOUND" || show.problem.code === "VALIDATION_FAILED") notFound();
    return { ok: false, forbidden: show.problem.code === "FORBIDDEN", me: account };
  }
  const data = show.data;
  const club = account?.clubs.find((mine) => mine.clubId === data.clubId);
  const roles = account?.shows.find((mine) => mine.showId === data.showId)?.roles ?? [];
  const officer = isOfficer(club?.role);
  return {
    ok: true,
    context: {
      token,
      show: data,
      me: account,
      club,
      roles,
      officer,
      canEdit: officer || roles.includes("LEAD"),
      ended: data.status === "ENDED" || data.phase === "ENDED",
      published: data.status !== "DRAFT",
      free: data.ticketingMode === "FREE_GENERAL_ADMISSION",
      href: `/shows/${encodeURIComponent(data.showId)}`,
    },
  };
});

// The audience page of a published show: the pamphlet at LIVE (S029).
export function programUrl(context: ShowContext): string | undefined {
  const live = process.env.STAGE_LIVE_URL ?? (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
  if (!live || !context.club || !context.published) return undefined;
  return new URL(`/clubs/${encodeURIComponent(context.club.slug)}/shows/${encodeURIComponent(context.show.slug)}`, live).href;
}
