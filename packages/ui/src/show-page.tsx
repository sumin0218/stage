import type { ReactNode } from "react";
import { clubGenreNames, type ClubGenre } from "./club-genre";
import { ProgramBooking, ProgramPhaseBadge, ProgramPhaseProvider, type ProgramPhase } from "./program-phase";
import { formatProgramSchedule } from "./program-time";
import { ShowScene, showLook } from "./show-look";

type BookingStatus = "NOT_OPEN" | "OPEN" | "SOLD_OUT" | "CLOSED";

// The fields of ShowPage in openapi.yaml that the page draws. The studio preview and the audience
// page pass the API response as it is.
export interface ShowPageData {
  showId: string;
  clubName: string;
  clubGenre: ClubGenre;
  name: string;
  startsAt: string | null;
  endsAt?: string | null;
  phase?: ProgramPhase | null;
  venueName: string | null;
  venueLocation: string | null;
  posterUrl: string | null;
  booking: { status: BookingStatus; opensAt: string | null } | null;
  venueGuide: string | null;
  description: string | null;
  notice: string | null;
  // The show photos in the order they were added (D35). Never drawn in the poster's place.
  photoUrls?: string[];
  performers: { artistId: string; name: string; photoUrl: string | null; bio: string | null }[];
}

// Names as audiences see them (docs/domain/glossary.md, 예매 상태, 무대 상태).
const bookingNames: Record<BookingStatus, string> = { NOT_OPEN: "오픈 전", OPEN: "예매 중", SOLD_OUT: "매진", CLOSED: "마감" };
export function ShowPageView({ page, formatTime, tools }: {
  page: ShowPageData;
  tools?: ReactNode;
  formatTime: (instant: string) => string;
}) {
  const look = showLook(page.showId);
  const booking = page.booking
    ? `${bookingNames[page.booking.status]}${page.booking.status === "NOT_OPEN" && page.booking.opensAt ? ` · ${formatTime(page.booking.opensAt)}부터` : ""}`
    : "티켓 없이 선착순 입장해요.";
  // Drawn on the server for each request (the audience page and the studio preview are dynamic).
  const renderedAt = Date.now();
  return (
    <ProgramPhaseProvider key={`${page.showId}/${page.phase}/${page.startsAt}/${page.endsAt}`} phase={page.phase ?? null} startsAt={page.startsAt} endsAt={page.endsAt ?? null} renderedAt={renderedAt}>
      {/* The audience page and its studio preview are LIVE's, so they take LIVE pink (D55). */}
      <article className="show-page program-page tone-pink" aria-labelledby="show-page-name">
        <div className="program-poster">
          {page.posterUrl && <img className="program-backdrop" src={page.posterUrl} alt="" aria-hidden="true" />}
          {page.posterUrl
            ? <img src={page.posterUrl} alt={`${page.name} 포스터`} />
            : <ShowScene scene={look.scene} />}
          <ProgramBooking>{booking}</ProgramBooking>
        </div>
        <div className="program-content">
          <div className="program-kicker"><p className="show-page-club">{page.clubName}</p>{tools}</div>
          <h1 id="show-page-name">{page.name}</h1>
          <ProgramPhaseBadge />
          <dl className="facts" id="program-facts">
            <div><dt>장소</dt><dd>{page.venueName ?? "미정"}</dd></div>
            {page.venueLocation && <div><dt>위치</dt><dd>{page.venueLocation}</dd></div>}
            <div><dt>일시</dt><dd>{page.startsAt ? formatTime(page.startsAt) : "미정"}</dd></div>
            <div><dt>참여 동아리</dt><dd>{page.clubName}</dd></div>
            <div><dt>장르</dt><dd>{clubGenreNames[page.clubGenre]}</dd></div>
          </dl>
          {page.performers.length > 0 && (
            <section className="page-section" aria-labelledby="show-page-performers">
              <h2 id="show-page-performers" className="section-title">라인업</h2>
              <ul className="performers">
                {page.performers.map((performer) => (
                  <li key={performer.artistId} className="performer">
                    {performer.photoUrl && <img className="performer-photo" src={performer.photoUrl} alt="" />}
                    <div>
                      <span className="performer-name">{performer.name}</span>
                      {performer.bio && <p className="page-text">{performer.bio}</p>}
                    </div>
                  </li>
                ))}
              </ul>
              <details className="program-row">
                <summary><strong>출연자</strong><small>{page.performers.map(artist => artist.name).join(" · ")}</small></summary>
                {page.performers.map(artist => <p key={artist.artistId}>{artist.name}{artist.bio && ` · ${artist.bio}`}</p>)}
              </details>
            </section>
          )}

          <div className="program-row program-interest" aria-disabled="true" title="계정 연결 준비 중">
            <strong>관심 목록</strong><small>계정에 저장한 공연과 아티스트</small>
          </div>
          {page.description && (
            <section className="page-section" aria-labelledby="show-page-description">
              <h2 id="show-page-description" className="section-title">공연 소개</h2>
              <p className="page-text">{page.description}</p>
            </section>
          )}
          {/* Under the description, in the order they were added; none, and the section is not there (D35). */}
          {page.photoUrls && page.photoUrls.length > 0 && (
            <section className="page-section program-photos" aria-labelledby="show-page-photos">
              <h2 id="show-page-photos" className="section-title">공연 대표 사진</h2>
              <div>
                {page.photoUrls.map((url, index) => (
                  <img key={url} src={url} alt={`공연 사진 ${index + 1}`} loading="lazy" />
                ))}
              </div>
            </section>
          )}

          {page.startsAt && (
            <section className="page-section" aria-labelledby="program-schedule">
              <h2 id="program-schedule" className="section-title">공연 일정</h2>
              <p className="program-schedule-time">{formatProgramSchedule(page.startsAt, page.endsAt)}</p>
            </section>
          )}
          {page.venueGuide && (
            <section className="page-section" aria-labelledby="program-directions">
              <h2 id="program-directions" className="section-title">오시는 길</h2>
              <p className="page-text">{page.venueGuide}</p>
            </section>
          )}
          {page.notice && (
            <section className="page-section" aria-labelledby="show-page-notice">
              <h2 id="show-page-notice" className="section-title">유의사항</h2>
              <p className="page-text">{page.notice}</p>
            </section>
          )}
        </div>
      </article>
    </ProgramPhaseProvider>
  );
}
