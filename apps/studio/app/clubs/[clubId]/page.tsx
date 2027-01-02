import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Club, type ClubJoinLink, type ClubMemberList, type Me } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { isOfficer } from "../../../lib/roles";
import { LogoutButton } from "../../logout-button";
import { Crumbs, Shell } from "../../shell";
import { ShowCards } from "../../show-card";
import { JoinLinkSheet } from "./join-link";
import { AddMemberForm, MemberList } from "./members";

export const metadata = { title: "동아리 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-02: club info and members for every member; adding and expelling for officers, naming officers
// and handing over for the president. The page reads the role from the member list, and the API
// checks it again on every action.
// UC-04: the president makes a show here. Officers see every show of the club; members see the
// shows where they hold a role.
// UC-29: officers make, copy and turn off the join link here. Members are refused the link, so the
// answer is used only when the page shows the officer sheets.
export default async function ClubPage({ params, searchParams }: {
  params: Promise<{ clubId: string }>;
  searchParams: Promise<{ joinLink?: string }>;
}) {
  const { clubId } = await params;
  const { joinLink: linkState } = await searchParams;
  const token = await requireToken();
  const path = `/studio/clubs/${encodeURIComponent(clubId)}`;
  const [club, members, me, joinLink] = await Promise.all([
    callApi<Club>("GET", path, { token }),
    callApi<ClubMemberList>("GET", `${path}/members`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
    callApi<ClubJoinLink>("GET", `${path}/join-link`, { token }),
  ]);
  for (const result of [club, members, me, joinLink]) leaveIfSignedOut(result);

  if (!club.ok) {
    if (club.problem.code === "NOT_FOUND" || club.problem.code === "VALIDATION_FAILED") notFound();
    return (
      <Shell actions={<LogoutButton />} width="form">
        <div className="page-head">
          <h1>동아리</h1>
          <p className="lead">
            {club.problem.code === "FORBIDDEN"
              ? "이 동아리의 구성원만 볼 수 있어요. 동아리 임원진에게 가입 링크를 받거나 부원 추가를 요청하세요."
              : "지금은 동아리를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
          </p>
        </div>
        <p><Link href="/" className="button button-quiet">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }

  const meId = me.ok ? me.data.account.accountId : "";
  const myRole = members.ok ? members.data.items.find((member) => member.accountId === meId)?.role : undefined;
  const officer = isOfficer(myRole);
  const president = myRole === "PRESIDENT";
  const myShows = me.ok ? me.data.shows.filter((show) => show.clubId === club.data.clubId) : [];

  return (
    <Shell actions={<LogoutButton />}>
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }]} />
      <div className="club-head">
        <h1>{club.data.name}</h1>
        <span className="club-slug email">/{club.data.slug}</span>
        {club.data.description && <p className="lead">{club.data.description}</p>}
      </div>

      <section className="panel" aria-labelledby="shows">
        <h2 id="shows" className="section-title">공연</h2>
        {myShows.length === 0 ? (
          <p className="empty">
            {president
              ? "아직 공연이 없어요. 공연을 만들 때 공연 대표를 정하고, 정하지 않으면 내가 맡아요."
              : officer
                ? "아직 이 동아리 공연이 없어요. 공연은 대표가 만들어요."
                : "이 동아리에서 역할을 받은 공연이 없어요. 공연은 대표가 만들고, 공연에서 맡을 역할은 임원진이 정해요."}
          </p>
        ) : (
          <ShowCards shows={myShows} clubs={me.ok ? me.data.clubs : []} />
        )}
        {president && (
          <p className="panel-actions">
            <Link href={`/clubs/${encodeURIComponent(club.data.clubId)}/shows/new`} className="button">공연 만들기</Link>
          </p>
        )}
      </section>

      {myRole && <p className="panel-actions">
        <Link className="button button-quiet" href={`/clubs/${encodeURIComponent(club.data.clubId)}/artists`}>아티스트 관리</Link>
      </p>}

      <section className="panel" aria-labelledby="members">
        <h2 id="members" className="section-title">구성원 {members.ok ? `${members.data.memberCount}명` : ""}</h2>
        {members.ok ? (
          <MemberList clubId={club.data.clubId} members={members.data.items} meId={meId} viewerRole={myRole} />
        ) : (
          <p className="empty">지금은 구성원 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        )}
      </section>

      {officer ? (
        <>
          <section className="sheet" aria-labelledby="join-link">
            <h2 id="join-link" className="sheet-title">가입 링크</h2>
            <JoinLinkSheet
              clubId={club.data.clubId}
              live={joinLink.ok ? joinLink.data : null}
              unknown={!joinLink.ok && joinLink.problem.code !== "NOT_FOUND"}
              turnedOff={linkState === "off"}
            />
          </section>
          <section className="sheet" aria-labelledby="add-member">
            <h2 id="add-member" className="sheet-title">부원 추가</h2>
            <AddMemberForm clubId={club.data.clubId} />
          </section>
        </>
      ) : (
        <p className="empty">부원 추가, 가입 링크, 방출은 임원진이, 임원진 지정과 대표 넘기기는 대표가 해요.</p>
      )}
    </Shell>
  );
}
