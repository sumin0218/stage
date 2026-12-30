import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type ClubMember, type Me, type ShowParticipant, type StudioShow } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { isOfficer } from "../../../../lib/roles";
import { LogoutButton } from "../../../logout-button";
import { Crumbs, Shell } from "../../../shell";
import { ChangeLeadForm, GrantRoleForm, ParticipantList, type MemberOption } from "./participants";

export const metadata = { title: "공연 참여자 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-05: the lead, staff and artists of a show. Officers of the club that runs the show see the list
// and give or take back the staff and artist roles; the president also changes the lead (R38). The
// page reads the role from /studio/me, and the API checks it again on every request.
export default async function ParticipantsPage({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const token = await requireToken();
  const path = `/studio/shows/${encodeURIComponent(showId)}`;
  const [show, me, participants] = await Promise.all([
    callApi<StudioShow>("GET", path, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
    callApi<ShowParticipant[]>("GET", `${path}/participants`, { token }),
  ]);
  for (const result of [show, me, participants]) leaveIfSignedOut(result);

  if (!show.ok) {
    if (show.problem.code === "NOT_FOUND" || show.problem.code === "VALIDATION_FAILED") notFound();
    return <Refused showId={showId} forbidden={show.problem.code === "FORBIDDEN"} />;
  }
  const club = me.ok ? me.data.clubs.find((mine) => mine.clubId === show.data.clubId) : undefined;
  if (!participants.ok || !isOfficer(club?.role)) {
    return <Refused showId={showId} forbidden={participants.ok || participants.problem.code === "FORBIDDEN"} />;
  }

  const members = await callApi<ClubMember[]>("GET", `/studio/clubs/${encodeURIComponent(show.data.clubId)}/members`, { token });
  leaveIfSignedOut(members);
  const meId = me.ok ? me.data.account.accountId : "";
  const president = club?.role === "PRESIDENT";
  const lead = participants.data.find((participant) => participant.roles.includes("LEAD"));
  const option = (member: ClubMember): MemberOption => ({
    value: member.accountId,
    label: `${member.name}${member.accountId === meId ? " (나)" : ""}${member.email ? ` · ${member.email}` : ""}`,
  });
  const memberOptions = members.ok ? members.data.map(option) : [];
  const leadOptions = members.ok ? members.data.filter((member) => member.accountId !== lead?.accountId).map(option) : [];
  const showHref = `/shows/${encodeURIComponent(show.data.showId)}`;

  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs
        items={[
          { href: "/", label: "스튜디오 홈" },
          ...(club ? [{ href: `/clubs/${encodeURIComponent(club.clubId)}`, label: club.name }] : []),
          { href: showHref, label: show.data.name },
        ]}
      />
      <div className="page-head">
        <h1>공연 참여자</h1>
        <p className="lead">
          {show.data.name}의 공연 대표, 스태프, 아티스트예요. 공연 역할은 이 동아리 구성원에게만 줄 수 있어요.
        </p>
      </div>

      <Link className="sheet" href={`/clubs/${encodeURIComponent(show.data.clubId)}/artists?show=${encodeURIComponent(show.data.showId)}`}>
        <strong>아티스트 관리</strong>
        <small className="form-note">프로필 등록 · 계정 연결</small>
      </Link>

      <section className="panel" aria-labelledby="participants">
        <h2 id="participants" className="section-title">참여자 {participants.data.length}명</h2>
        <ParticipantList showId={show.data.showId} participants={participants.data} meId={meId} />
      </section>

      <section className="sheet" aria-labelledby="grant-role">
        <h2 id="grant-role" className="sheet-title">역할 주기</h2>
        {members.ok ? (
          <GrantRoleForm showId={show.data.showId} members={memberOptions} />
        ) : (
          <p className="form-note">지금은 구성원 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        )}
      </section>

      {president ? (
        <section className="sheet" aria-labelledby="change-lead">
          <h2 id="change-lead" className="sheet-title">공연 대표 바꾸기</h2>
          {!members.ok ? (
            <p className="form-note">지금은 구성원 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
          ) : leadOptions.length === 0 ? (
            <p className="form-note">공연 대표를 맡길 다른 구성원이 없어요. 먼저 동아리에 부원을 추가해 주세요.</p>
          ) : (
            <ChangeLeadForm showId={show.data.showId} leadName={lead?.name ?? "지금 공연 대표"} members={leadOptions} />
          )}
        </section>
      ) : (
        <p className="empty">공연 대표는 동아리 대표가 바꿔요.</p>
      )}
      <p className="form-links"><Link href={showHref}>공연으로 돌아가기</Link></p>
    </Shell>
  );
}

function Refused({ showId, forbidden }: { showId: string; forbidden: boolean }) {
  return (
    <Shell actions={<LogoutButton />} width="form">
      <div className="page-head">
        <h1>공연 참여자</h1>
        <p className="lead">
          {forbidden
            ? "공연 참여자는 이 공연을 여는 동아리의 임원진이 관리해요."
            : "지금은 공연 참여자를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
        </p>
      </div>
      <p>
        <Link href={`/shows/${encodeURIComponent(showId)}`} className="button button-quiet">공연으로 돌아가기</Link>
      </p>
    </Shell>
  );
}
