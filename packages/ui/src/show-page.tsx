import { ShowScene, showLook } from "./show-look";

type BookingStatus = "NOT_OPEN" | "OPEN" | "SOLD_OUT" | "CLOSED";
type SegmentStatus = "SCHEDULED" | "LIVE" | "DONE" | "SKIPPED";

// The fields of ShowPage in openapi.yaml that the page draws. The studio preview and the audience
// page pass the API response as it is.
export interface ShowPageData {
  showId: string;
  clubName: string;
  name: string;
  startsAt: string | null;
  venueName: string | null;
  posterUrl: string | null;
  accentColor: string | null;
  booking: { status: BookingStatus; opensAt: string | null } | null;
  venueGuide: string | null;
  description: string | null;
  notice: string | null;
  performers: { artistId: string; name: string; photoUrl: string | null; bio: string | null }[];
  setlist: {
    segmentId: string;
    position: number;
    title: string;
    artists: { artistId: string; name: string }[];
    status: SegmentStatus;
    plannedStartAt: string | null;
  }[];
}

// Names as audiences see them (docs/domain/glossary.md, 예매 상태, 무대 상태).
const bookingNames: Record<BookingStatus, string> = { NOT_OPEN: "오픈 전", OPEN: "예매 중", SOLD_OUT: "매진", CLOSED: "마감" };
const segmentNames: Partial<Record<SegmentStatus, string>> = { LIVE: "공연 중", DONE: "완료", SKIPPED: "생략" };

// The show page (UC-07, UC-22): the show card in its accent, then the introduction, the setlist,
// the performers, the venue guide and the notice. A section with nothing in it is left out. The
// apps pass how they write times, in Korea time: the full date and time, and the clock alone.
export function ShowPageView({ page, formatTime, formatClock }: {
  page: ShowPageData;
  formatTime: (instant: string) => string;
  formatClock: (instant: string) => string;
}) {
  const look = showLook(page.showId, page.accentColor);
  const booking = page.booking
    ? `${bookingNames[page.booking.status]}${page.booking.status === "NOT_OPEN" && page.booking.opensAt ? ` · ${formatTime(page.booking.opensAt)}부터` : ""}`
    : "예매 없음";
  return (
    <div className="show-page">
      <article className={`show-card show-detail tone-${look.tone}`} aria-labelledby="show-page-name">
        <div className="show-card-head">
          <div className="show-page-title">
            <p className="show-page-club">{page.clubName}</p>
            <h1 id="show-page-name">{page.name}</h1>
          </div>
        </div>
        <div className="show-card-body">
          {page.posterUrl
            ? <img className="show-poster" src={page.posterUrl} alt={`${page.name} 포스터`} />
            : <ShowScene scene={look.scene} />}
          <dl className="facts">
            <div className="fact-wide">
              <dt>일시</dt>
              <dd>{page.startsAt ? formatTime(page.startsAt) : "미정"}</dd>
            </div>
            <div>
              <dt>공연장</dt>
              <dd>{page.venueName ?? "미정"}</dd>
            </div>
            <div>
              <dt>예매</dt>
              <dd>{booking}</dd>
            </div>
          </dl>
        </div>
      </article>

      {page.performers.length > 0 && (
        <section className="page-section" aria-labelledby="show-page-performers">
          <h2 id="show-page-performers" className="section-title">출연자</h2>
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
        </section>
      )}

      {page.description && (
        <section className="page-section" aria-labelledby="show-page-description">
          <h2 id="show-page-description" className="section-title">공연 소개</h2>
          <p className="page-text">{page.description}</p>
        </section>
      )}

      {page.setlist.length > 0 && (
        <section className="page-section" aria-labelledby="show-page-setlist">
          <h2 id="show-page-setlist" className="section-title">셋리스트</h2>
          <ol className="setlist">
            {page.setlist.map((segment) => (
              <li key={segment.segmentId} className="setlist-item" data-status={segment.status}>
                <span className="setlist-position" aria-hidden="true">{segment.position}</span>
                <div className="setlist-text">
                  <span className="setlist-title">
                    <span className="sr-only">{segment.position}번 무대, </span>
                    {segment.title}
                  </span>
                  {segment.artists.length > 0 && (
                    <span className="setlist-artists">{segment.artists.map((artist) => artist.name).join(", ")}</span>
                  )}
                </div>
                <span className="setlist-time">
                  {segmentNames[segment.status]
                    ? <span className="tag">{segmentNames[segment.status]}</span>
                    : segment.plannedStartAt && (
                      <>
                        <span className="sr-only">예정 시각 </span>
                        {formatClock(segment.plannedStartAt)}
                      </>
                    )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {page.venueGuide && (
        <section className="page-section" aria-labelledby="show-page-venue">
          <h2 id="show-page-venue" className="section-title">공연장 안내</h2>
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
  );
}
