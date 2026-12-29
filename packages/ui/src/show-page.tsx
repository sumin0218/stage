import { ShowScene, showLook } from "./show-look";

type BookingStatus = "NOT_OPEN" | "OPEN" | "SOLD_OUT" | "CLOSED";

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
}

// Names as audiences see them (docs/domain/glossary.md, 예매 상태, 무대 상태).
const bookingNames: Record<BookingStatus, string> = { NOT_OPEN: "오픈 전", OPEN: "예매 중", SOLD_OUT: "매진", CLOSED: "마감" };
export function ShowPageView({ page, formatTime }: {
  page: ShowPageData;
  formatTime: (instant: string) => string;
}) {
  const look = showLook(page.showId, page.accentColor);
  const booking = page.booking
    ? `${bookingNames[page.booking.status]}${page.booking.status === "NOT_OPEN" && page.booking.opensAt ? ` · ${formatTime(page.booking.opensAt)}부터` : ""}`
    : "티켓 없이 입장";
  return (
    <article className={`show-page program-page tone-${look.tone}`} aria-labelledby="show-page-name">
      <div className="program-poster">
        {page.posterUrl
          ? <img src={page.posterUrl} alt={`${page.name} 포스터`} />
          : <ShowScene scene={look.scene} />}
      </div>
      <div className="program-content">
        <p className="show-page-club">{page.clubName}</p>
        <h1 id="show-page-name">{page.name}</h1>
        <dl className="facts" id="program-facts">
          <div><dt>장소</dt><dd>{page.venueName ?? "미정"}</dd></div>
          <div><dt>위치</dt><dd>{page.venueGuide ?? "안내 준비 중"}</dd></div>
          <div><dt>일시</dt><dd>{page.startsAt ? formatTime(page.startsAt) : "미정"}</dd></div>
          <div><dt>참여 동아리</dt><dd>{page.clubName}</dd></div>
        </dl>
        <p className="program-booking">{booking}</p>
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
          </section>
        )}

        {page.description && (
          <section className="page-section" aria-labelledby="show-page-description">
            <h2 id="show-page-description" className="section-title">공연 소개</h2>
            <p className="page-text">{page.description}</p>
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
  );
}
