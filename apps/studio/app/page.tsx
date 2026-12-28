import { isApiReady } from "@stage/api-client";
import { Mascot, StageCover } from "@stage/ui";
import Link from "next/link";
import { callApi, type Me } from "../lib/api";
import { sessionToken } from "../lib/cookies";
import { clubRoles } from "../lib/labels";
import { LogoutButton } from "./logout-button";
import { Shell } from "./shell";
import { ShowCards } from "./show-card";

export const dynamic = "force-dynamic";

export default async function Home() {
  const token = await sessionToken();
  if (token) {
    const me = await callApi<Me>("GET", "/studio/me", { token });
    if (me.ok) return <Dashboard me={me.data} />;
  }
  return (
    <StageCover
      studio={true}
      online={await isApiReady(process.env.STAGE_API_URL)}
      message="동아리 멤버와 공연을 준비하고, 관객에게 포스터와 공연 링크를 한 번에 보내세요."
    >
      <nav className="cover-actions" aria-label="계정">
        <Link href="/signup" className="button">계정 만들기<span aria-hidden="true">↗</span></Link>
        <Link href="/login">로그인</Link>
      </nav>
    </StageCover>
  );
}

// UC-01 step 2: the clubs the account belongs to, the shows where it holds a role and every show
// of the clubs where it is an officer. A show opens its page (UC-04). An account with no club
// applies for one (UC-30); a STAGE admin also gets the way to the admin page (D14).
function Dashboard({ me }: { me: Me }) {
  return (
    <Shell actions={<LogoutButton />}>
      <div className="page-head dashboard-head">
        <h1 className="sr-only">공연 스튜디오</h1>
        {me.clubs.length === 0 && me.shows.length === 0 && (
          <div className="spot"><Mascot name="mic" /><Mascot name="ticket" /></div>
        )}
        <p className="lead">{me.account.name}님, 반가워요!</p>

      </div>

      {me.clubs.length > 0 && (
        <nav className="work-links" aria-label="스튜디오 바로가기">
          <a href="#my-shows">내 공연</a>
          <a href="#my-clubs">내 동아리</a>
          {me.isStageAdmin && <a href="#stage-admin">관리</a>}
        </nav>
      )}
      <section className="panel" aria-labelledby="my-shows">
        <h2 id="my-shows" className="section-title">
          내 공연
          {me.shows.length > 0 && <span className="count-badge">{me.shows.length}<span className="sr-only">개</span></span>}
        </h2>
        {me.shows.length === 0 ? (
          <p className="empty">
            역할을 받은 공연이 없어요. 공연은 동아리 대표가 만들고, 공연에서 맡을 역할은 임원진이 정해요.
          </p>
        ) : (
          <ShowCards shows={me.shows} clubs={me.clubs} />
        )}
      </section>

      <section className="panel" aria-labelledby="my-clubs">
        <h2 id="my-clubs" className="section-title">내 동아리</h2>
        {me.clubs.length === 0 ? (
          <p className="empty">
            아직 가입한 동아리가 없어요. 동아리 임원진에게 가입 링크를 받거나, 계정 이메일로 부원 추가를 요청하세요. 동아리 대표라면 동아리 등록을 신청할 수 있어요.
          </p>
        ) : (
          <ul className="club-cards">
            {me.clubs.map((club) => (
              <li key={club.clubId} className="club-card tone-blue">
                <div className="club-card-text">
                  <h3>
                    <Link href={`/clubs/${encodeURIComponent(club.clubId)}`} className="club-card-title">{club.name}</Link>
                  </h3>
                  <span className="club-card-meta email">/{club.slug}</span>
                  <span className="tag">{clubRoles[club.role]}</span>
                </div>
                <span className="arrow" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22">
                    <path d="M5 12 H18 M13 6 L19 12 L13 18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="panel-actions">
          <Link href="/clubs/apply" className="button button-quiet">동아리 등록 신청</Link>
        </p>
      </section>

      {me.isStageAdmin && (
        <section className="panel" aria-labelledby="stage-admin">
          <h2 id="stage-admin" className="section-title">STAGE 관리</h2>
          <p className="empty">동아리 등록 신청을 확인하고 승인하거나 반려해요.</p>
          <p className="panel-actions">
            <Link href="/admin" className="button">STAGE 관리 열기</Link>
          </p>
        </section>
      )}
    </Shell>
  );
}
