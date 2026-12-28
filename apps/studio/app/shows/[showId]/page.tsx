import { ShowScene, showLook } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Me, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { formatShowTime, toLocalInput } from "../../../lib/datetime";
import { clubRoles, showRoles, ticketingModes } from "../../../lib/labels";
import { isOfficer } from "../../../lib/roles";
import { LogoutButton } from "../../logout-button";
import { Crumbs, Shell } from "../../shell";
import { StatusSticker } from "../../show-card";
import { ShowInfoForm } from "./show-info-form";

export const metadata = { title: "공연 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-04: a show's basic info for its participants and the officers of its club, and the form to change
// it for its lead and those officers. UC-05: officers go from here to the show participants. The page reads the roles from /studio/me, and the API checks them
// again on every request.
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
  const officer = isOfficer(club?.role);
  const canEdit = roles.includes("LEAD") || officer;
  const published = data.status !== "DRAFT";
  const look = showLook(data.showId);

  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs
        items={[
          { href: "/", label: "스튜디오 홈" },
          ...(club ? [{ href: `/clubs/${encodeURIComponent(club.clubId)}`, label: club.name }] : []),
        ]}
      />
      <article className={`show-card show-detail tone-${look.tone}`} aria-labelledby="show-name">
        <div className="show-card-head">
          <h1 id="show-name">{data.name}</h1>
          <StatusSticker status={data.status} />
        </div>
        <div className="show-card-body">
          <ShowScene scene={look.scene} />
          <dl className="facts">
            <div className="fact-wide">
              <dt>일시</dt>
              <dd>{data.startsAt ? formatShowTime(data.startsAt) : "미정"}</dd>
            </div>
            <div>
              <dt>공연장</dt>
              <dd>{data.venueName ?? "미정"}</dd>
            </div>
            <div>
              <dt>예매 방식</dt>
              <dd>{ticketingModes[data.ticketingMode].name}</dd>
            </div>
            <div className="fact-wide">
              <dt>주소 이름</dt>
              <dd className="email">{data.slug}</dd>
            </div>
          </dl>
          <div className="show-card-foot">
            <span>{club?.name ?? ""}</span>
            <span className="tags">
              <span className="sr-only">내 역할: </span>
              {roles.length === 0 && club
                ? <span className="tag">{clubRoles[club.role]}</span>
                : roles.map((role) => <span key={role} className="tag">{showRoles[role]}</span>)}
            </span>
          </div>
        </div>
      </article>

      {officer && (
        <p className="panel-actions">
          <Link href={`/shows/${encodeURIComponent(data.showId)}/participants`} className="button button-quiet">
            공연 참여자 관리
          </Link>
        </p>
      )}

      {canEdit && data.status !== "ENDED" ? (
        <section className="sheet" aria-labelledby="edit-info">
          <h2 id="edit-info" className="sheet-title">기본 정보 수정</h2>
          <ShowInfoForm
            showId={data.showId}
            savedStartsAt={data.startsAt}
            published={published}
            initial={{
              name: data.name,
              startsAt: toLocalInput(data.startsAt),
              venueName: data.venueName ?? "",
              ticketingMode: data.ticketingMode,
            }}
          />
        </section>
      ) : (
        <p className="empty">
          {data.status === "ENDED" ? "종료된 공연은 고칠 수 없어요." : "공연 정보 수정은 공연 대표와 임원진이 해요."}
        </p>
      )}
    </Shell>
  );
}
