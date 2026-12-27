import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Me, type StudioShow } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { formatShowTime, toLocalInput } from "../../../lib/datetime";
import { showRoles, showStatuses, ticketingModes } from "../../../lib/labels";
import { LogoutButton } from "../../logout-button";
import { Shell } from "../../shell";
import { ShowInfoForm } from "./show-info-form";

export const metadata = { title: "공연 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-04: a show's basic info for its staff, and the form to change it for its leads. The page
// reads the roles from /studio/me, and the API checks them again on every request.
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
      <Shell actions={<LogoutButton />}>
        <h1>공연</h1>
        <p className="lead">
          {show.problem.code === "FORBIDDEN"
            ? "이 공연의 공연 스태프만 볼 수 있어요. 대표 운영진에게 공연 역할을 받아야 해요."
            : "지금은 공연을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
        </p>
        <p className="form-links"><Link href="/">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }

  const data = show.data;
  const roles = me.ok ? (me.data.shows.find((mine) => mine.showId === data.showId)?.roles ?? []) : [];
  const club = me.ok ? me.data.clubs.find((mine) => mine.clubId === data.clubId) : undefined;
  const published = data.status !== "DRAFT";

  return (
    <Shell actions={<LogoutButton />}>
      <p className="form-links">
        <Link href="/">스튜디오 홈</Link>
        {club && <> · <Link href={`/clubs/${encodeURIComponent(club.clubId)}`}>{club.name}</Link></>}
      </p>
      <h1>{data.name}</h1>
      <p className="lead">
        <span className="tags">
          <span className="tag">{showStatuses[data.status]}</span>
          {roles.map((role) => <span key={role} className="tag">{showRoles[role]}</span>)}
        </span>
      </p>

      <section className="panel" aria-labelledby="show-info">
        <h2 id="show-info">공연 정보</h2>
        <dl className="facts">
          <dt>일시</dt>
          <dd>{data.startsAt ? formatShowTime(data.startsAt) : "미정"}</dd>
          <dt>공연장</dt>
          <dd>{data.venueName ?? "미정"}</dd>
          <dt>예매 방식</dt>
          <dd>{ticketingModes[data.ticketingMode].name}</dd>
          <dt>주소 이름</dt>
          <dd className="email">{data.slug}</dd>
        </dl>
      </section>

      {roles.includes("LEAD") && data.status !== "ENDED" ? (
        <section className="panel" aria-labelledby="edit-info">
          <h2 id="edit-info">기본 정보 수정</h2>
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
          {data.status === "ENDED" ? "종료된 공연은 고칠 수 없어요." : "공연 정보 수정은 대표 운영진이 해요."}
        </p>
      )}
    </Shell>
  );
}
