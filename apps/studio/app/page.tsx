import { isApiReady } from "@stage/api-client";
import { StageCover } from "@stage/ui";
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
      message="공연을 준비하고 운영하려면 로그인하세요."
    >
      <nav className="cover-actions" aria-label="계정">
        <Link href="/login" className="button">로그인</Link>
        <Link href="/signup" className="button button-quiet">계정 만들기</Link>
      </nav>
    </StageCover>
  );
}

// UC-01 step 2: the clubs the account belongs to and the shows where it holds a role. A show opens
// its page (UC-04).
function Dashboard({ me }: { me: Me }) {
  return (
    <Shell actions={<LogoutButton />}>
      <h1>공연 스튜디오</h1>
      <p className="lead">
        {me.account.name}님, 반가워요. <span className="email">{me.account.email}</span>
      </p>

      <section className="panel" aria-labelledby="my-shows">
        <h2 id="my-shows">내 공연</h2>
        {me.shows.length === 0 ? (
          <p className="empty">
            역할을 받은 공연이 없어요. 동아리 화면에서 공연을 만들거나, 대표 운영진에게 공연 스태프로 지정해 달라고 요청하세요.
          </p>
        ) : (
          <ShowCards shows={me.shows} />
        )}
      </section>

      <section className="panel" aria-labelledby="my-clubs">
        <h2 id="my-clubs">내 동아리</h2>
        {me.clubs.length === 0 ? (
          <p className="empty">
            아직 속한 동아리가 없어요. 동아리 관리자에게 이 이메일로 추가해 달라고 요청하거나 새 동아리를 만드세요.
          </p>
        ) : (
          <ul className="cards">
            {me.clubs.map((club) => (
              <li key={club.clubId} className="card">
                <Link href={`/clubs/${encodeURIComponent(club.clubId)}`} className="card-title">{club.name}</Link>
                <span className="tags"><span className="tag">{clubRoles[club.role]}</span></span>
              </li>
            ))}
          </ul>
        )}
        <p className="panel-actions">
          <Link href="/clubs/new" className="button button-quiet">동아리 만들기</Link>
        </p>
      </section>
    </Shell>
  );
}
