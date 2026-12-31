import { showLook } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Me, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { formatShowTime, toLocalInput } from "../../../lib/datetime";
import { clubRoles, rolesToName, showRoles, ticketingModes } from "../../../lib/labels";
import { isOfficer } from "../../../lib/roles";
import { LogoutButton } from "../../logout-button";
import { Crumbs, Shell } from "../../shell";
import { StatusSticker } from "../../show-card";
import { PublishPanel } from "./publish-panel";
import { ShowInfoForm } from "./show-info-form";
import { ShowPageForm } from "./show-page-form";

export const metadata = { title: "공연 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-04: a show's basic info for its participants and the officers of its club, and the form to change
// it for its lead and those officers. UC-05: officers go from here to the show participants. UC-07:
// everyone who opens the show previews its page; the lead and the officers set the page and publish.
// The page reads the roles from /studio/me, and the API checks them again on every request.
export default async function ShowPage({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const token = await requireToken();
  const [show, me] = await Promise.all([
    callApi<StudioShow>("GET", `/studio/shows/${encodeURIComponent(showId)}`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  for (const result of [show, me]) leaveIfSignedOut(result);

  if (!show.ok) {
    if (show.problem.code === "NOT_FOUND" || show.problem.code === "VALIDATION_FAILED") notFound();
    return (
      <Shell actions={<LogoutButton />} width="form">
        <div className="page-head">
          <h1>공연</h1>
          <p className="lead">
            {show.problem.code === "FORBIDDEN"
              ? "이 공연의 공연 참여자와 동아리 임원진만 볼 수 있어요. 임원진에게 공연 역할을 받아야 해요."
              : "지금은 공연을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
          </p>
        </div>
        <p><Link href="/" className="button button-quiet">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }

  const data = show.data;
  const roles = me.ok ? (me.data.shows.find((mine) => mine.showId === data.showId)?.roles ?? []) : [];
  const club = me.ok ? me.data.clubs.find((mine) => mine.clubId === data.clubId) : undefined;
  const named = rolesToName(roles, club?.role);
  const officer = isOfficer(club?.role);
  const liveOrigin = process.env.STAGE_LIVE_URL ??
    (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
  const publicProgram = data.status !== "DRAFT" && club && liveOrigin
    ? new URL(`/clubs/${encodeURIComponent(club.slug)}/shows/${encodeURIComponent(data.slug)}`, liveOrigin).href
    : undefined;
  const canEdit = roles.includes("LEAD") || officer;
  const ended = data.status === "ENDED" || data.phase === "ENDED";
  const published = data.status !== "DRAFT";
  const look = showLook(data.showId, data.accentColor);
  const showHref = `/shows/${encodeURIComponent(data.showId)}`;
  const missing = (["startsAt", "venueName"] as const).filter((field) => data[field] === null);

  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs
        items={[
          { href: "/", label: "스튜디오 홈" },
          ...(club ? [{ href: `/clubs/${encodeURIComponent(club.clubId)}`, label: club.name }] : []),
        ]}
      />
      {canEdit && !ended && (
        <nav className="work-links" aria-label="공연 관리">
          <a href="#show-name">개요</a>
          <a href="#edit-info">기본 정보</a>
          <a href="#edit-page">공연 페이지</a>
          {!published && <a href="#publish">공개</a>}
        </nav>
      )}
      <article className={`show-card show-detail tone-${look.tone}`} aria-labelledby="show-name">
        <div className="show-card-head">
          <h1 id="show-name">{data.name}</h1>
          <StatusSticker status={ended ? "ENDED" : data.status} />
        </div>
        <div className="show-card-body">
          {/* eslint-disable-next-line @next/next/no-img-element -- external poster URLs from the show API */}
          {data.posterUrl && <img className="show-poster" src={data.posterUrl} alt={data.name + " 포스터"} />}
          <dl className="facts">
            <div className="fact-wide">
              <dt>일시</dt>
              <dd>{data.startsAt ? formatShowTime(data.startsAt) : "미정"}</dd>
            </div>
            {data.endsAt && <div className="fact-wide"><dt>공연 종료 예정</dt><dd>{formatShowTime(data.endsAt)}</dd></div>}
            <div>
              <dt>공연장</dt>
              <dd>{data.venueName ?? "미정"}</dd>
            </div>
            <div>
              <dt>예매 방식</dt>
              <dd>{ticketingModes[data.ticketingMode].name}</dd>
            </div>
            <div className="fact-wide">
              <dt>공연 주소</dt>
              <dd className="email">{data.slug}</dd>
            </div>
          </dl>
          <div className="show-card-foot">
            <span>{club?.name ?? ""}</span>
            <span className="tags">
              <span className="sr-only">내 역할: </span>
              {named.length === 0 && club
                ? <span className="tag">{clubRoles[club.role]}</span>
                : named.map((role) => <span key={role} className="tag">{showRoles[role]}</span>)}
            </span>
          </div>
        </div>
      </article>

      <p className="panel-actions panel-actions-even">
        <Link href={`${showHref}/preview`} className="button button-quiet">공연 페이지 미리보기</Link>
        {publicProgram && <a href={publicProgram} className="button button-quiet">관객 팸플릿 열기</a>}
        {officer && <Link href={`${showHref}/participants`} className="button button-quiet">공연 참여자 관리</Link>}
      </p>

      {canEdit && !ended ? (
        <section className="sheet" aria-labelledby="edit-info">
          <details>
            <summary id="edit-info">기본 정보 수정</summary>
            <ShowInfoForm
              showId={data.showId}
              savedStartsAt={data.startsAt}
              savedEndsAt={data.endsAt}
              published={published}
              initial={{
                name: data.name,
                startsAt: toLocalInput(data.startsAt),
                endsAt: toLocalInput(data.endsAt),
                venueName: data.venueName ?? "",
                ticketingMode: data.ticketingMode,
              }}
            />
          </details>
        </section>
      ) : (
        <p className="empty">
          {ended ? "종료된 공연은 고칠 수 없어요." : "공연 정보 수정과 공개는 공연 대표와 임원진이 해요."}
        </p>
      )}

      {canEdit && !ended && (
        <section className="sheet" aria-labelledby="edit-page">
          <h2 id="edit-page" className="sheet-title">공연 페이지 꾸미기</h2>
          <ShowPageForm
            showId={data.showId}
            published={published}
            initial={{
              theme: data.theme,
              accentColor: data.accentColor ?? "",
              description: data.description ?? "",
              venueGuide: data.venueGuide ?? "",
              notice: data.notice ?? "",
            }}
          />
        </section>
      )}

      {canEdit && data.status === "DRAFT" && (
        <section className="sheet" aria-labelledby="publish">
          <h2 id="publish" className="sheet-title">공개</h2>
          <p className="form-note">공개하기 전에는 이 공연의 참여자와 임원진만 공연 페이지를 미리 볼 수 있어요.</p>
          {!data.endsAt && <p className="form-note">공개 전에 공연 종료 예정 시각을 입력해 주세요.</p>}
          <PublishPanel
            showId={data.showId}
            missing={missing}
            modeName={ticketingModes[data.ticketingMode].name}
            free={data.ticketingMode === "FREE_GENERAL_ADMISSION"}
          />
        </section>
      )}
      {data.status === "PUBLISHED" && data.publishedAt && (
        <p className="lead-sub">{formatShowTime(data.publishedAt)}에 공개했어요.</p>
      )}
    </Shell>
  );
}
