import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Club, type ClubMember, type Me } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { LogoutButton } from "../../logout-button";
import { Shell } from "../../shell";
import { ShowCards } from "../../show-card";
import { AddMemberForm, MemberList } from "./members";

export const metadata = { title: "동아리 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-02: club info and members for every member; adding, role changes and removal for admins.
// The page reads the role from the member list, and the API checks it again on every action.
// UC-04: any member makes a show here. Only shows the account holds a role in are listed.
export default async function ClubPage({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const token = await requireToken();
  const path = `/studio/clubs/${encodeURIComponent(clubId)}`;
  const [club, members, me] = await Promise.all([
    callApi<Club>("GET", path, { token }),
    callApi<ClubMember[]>("GET", `${path}/members`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  for (const result of [club, members, me]) leaveIfSignedOut(result);

  if (!club.ok) {
    if (club.problem.code === "NOT_FOUND" || club.problem.code === "VALIDATION_FAILED") notFound();
    return (
      <Shell actions={<LogoutButton />}>
        <h1>동아리</h1>
        <p className="lead">
          {club.problem.code === "FORBIDDEN"
            ? "이 동아리의 구성원만 볼 수 있어요. 동아리 관리자에게 구성원으로 추가해 달라고 요청하세요."
            : "지금은 동아리를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
        </p>
        <p className="form-links"><Link href="/">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }

  const meId = me.ok ? me.data.account.accountId : "";
  const myRole = members.ok ? members.data.find((member) => member.accountId === meId)?.role : undefined;
  const manage = myRole === "ADMIN";
  const myShows = me.ok ? me.data.shows.filter((show) => show.clubId === club.data.clubId) : [];

  return (
    <Shell actions={<LogoutButton />}>
      <p className="form-links"><Link href="/">스튜디오 홈</Link></p>
      <h1>{club.data.name}</h1>
      <p className="lead">
        <span className="email">/{club.data.slug}</span>
        {club.data.description && <span className="club-description">{club.data.description}</span>}
      </p>

      <section className="panel" aria-labelledby="shows">
        <h2 id="shows">공연</h2>
        {myShows.length === 0 ? (
          <p className="empty">이 동아리에서 역할을 받은 공연이 없어요. 구성원 누구나 공연을 만들 수 있고, 만든 사람이 대표 운영진이 돼요.</p>
        ) : (
          <ShowCards shows={myShows} />
        )}
        <p className="panel-actions">
          <Link href={`/clubs/${encodeURIComponent(club.data.clubId)}/shows/new`} className="button button-quiet">공연 만들기</Link>
        </p>
      </section>

      <section className="panel" aria-labelledby="members">
        <h2 id="members">구성원 {members.ok ? `${members.data.length}명` : ""}</h2>
        {members.ok ? (
          <MemberList clubId={club.data.clubId} members={members.data} meId={meId} manage={manage} />
        ) : (
          <p className="empty">지금은 구성원 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        )}
      </section>

      {manage ? (
        <section className="panel" aria-labelledby="add-member">
          <h2 id="add-member">구성원 추가</h2>
          <AddMemberForm clubId={club.data.clubId} />
        </section>
      ) : (
        <p className="empty">구성원 추가와 제외, 관리자 지정은 동아리 관리자가 해요.</p>
      )}
    </Shell>
  );
}
