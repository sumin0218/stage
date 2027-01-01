import Link from "next/link";
import { Fragment } from "react";
import type { Me, ShowPhase, ShowStatus } from "../lib/api";
import { formatShowTime, shortShowTime } from "../lib/datetime";
import { clubRoles, rolesToName, showRoles, showStatuses, ticketingModes } from "../lib/labels";

type MyShow = Me["shows"][number];

const stickerClass: Record<ShowStatus | "ENDED", string> = {
  DRAFT: "sticker",
  PUBLISHED: "sticker sticker-published",
  ENDED: "sticker sticker-ended",
};

// A published show past its end reads 종료; the status stays PUBLISHED (R49).
export function StatusSticker({ status, phase }: { status: ShowStatus; phase: ShowPhase | null }) {
  const shown = phase === "ENDED" ? "ENDED" : status;
  return <span className={stickerClass[shown]}>{showStatuses[shown]}</span>;
}

// A show the account holds a role in, or a show of a club where it is an officer, as a collectible
// card on the studio home and the club page. Without a show role the card names the club role.
// The whole card opens the show; the title link carries the name. The card shows the date without
// the year, so screen readers get the full date instead.
export function ShowCards({ shows, clubs }: { shows: MyShow[]; clubs: Me["clubs"] }) {
  const clubsById = new Map(clubs.map((club) => [club.clubId, club]));
  return (
    <ul className="show-cards">
      {shows.map((show) => {
        const club = clubsById.get(show.clubId);
        const named = rolesToName(show.roles, club?.role);
        return (
          <li key={show.showId} className="show-card tone-yellow">
            <div className="show-scene" aria-hidden="true" />
            <div className="show-card-head">
              <h3>
                <Link href={`/shows/${encodeURIComponent(show.showId)}`} className="show-card-title">{show.name}</Link>
              </h3>
              <StatusSticker status={show.status} phase={show.phase} />
            </div>
            <div className="show-card-body">

              <dl className="facts">
                <div>
                  <dt>일시</dt>
                  <dd>
                    {show.startsAt ? (
                      <>
                        <span aria-hidden="true">{shortShowTime(show.startsAt)}</span>
                        <span className="sr-only">{formatShowTime(show.startsAt)}</span>
                      </>
                    ) : "미정"}
                  </dd>
                </div>
                <div>
                  <dt>공연장</dt>
                  <dd>{show.venueName ?? "미정"}</dd>
                </div>
                <div>
                  <dt>예매 방식</dt>
                  <dd>{ticketingModes[show.ticketingMode].short}</dd>
                </div>
                <div>
                  <dt>내 역할</dt>
                  <dd>
                    {named.length === 0 && club ? clubRoles[club.role] : named.map((role, index) => (
                      <Fragment key={role}>{index > 0 && ", "}<span>{showRoles[role]}</span></Fragment>
                    ))}
                  </dd>
                </div>
              </dl>
              <div className="show-card-foot">
                <span>{club?.name ?? show.clubSlug}</span>
                <span className="email">{show.slug}</span>
                <span aria-hidden="true">공연 관리 ›</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
