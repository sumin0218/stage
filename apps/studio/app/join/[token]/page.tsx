import { ColorCard } from "@stage/ui";
import Link from "next/link";
import { redirect } from "next/navigation";
import { callApi, type ClubJoinLinkPreview } from "../../../lib/api";
import { sessionToken } from "../../../lib/cookies";
import { LogoutButton } from "../../logout-button";
import { Shell } from "../../shell";
import { signInFirst } from "./actions";
import { JoinForm } from "./join-form";
import { linkOff, linkUnknown, tokenShape } from "./texts";

// The address carries the link's token, so no page reached from here is told where the user came from.
export const metadata = { title: "동아리 가입 | STAGE Studio", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

// UC-29 for the one who got the link. Without a session the page offers login and sign-up and comes
// back here after either. With one, a member goes straight to the club, and anyone else sees which
// club the link opens before joining.
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await sessionToken();
  if (!tokenShape.test(token)) return <Unusable text={linkUnknown} signedIn={Boolean(session)} />;
  if (!session) return <SignedOut token={token} />;

  const preview = await callApi<ClubJoinLinkPreview>("POST", "/studio/join-links/lookup", {
    token: session,
    body: { token },
  });
  if (!preview.ok) {
    switch (preview.problem.code) {
      // The session has ended: logging in again comes back here.
      case "UNAUTHENTICATED":
        return <SignedOut token={token} />;
      case "JOIN_LINK_DISABLED":
        return <Unusable text={linkOff} signedIn />;
      case "NOT_FOUND":
      case "VALIDATION_FAILED":
        return <Unusable text={linkUnknown} signedIn />;
      default:
        return <Unusable text="지금은 가입 링크를 확인할 수 없어요. 잠시 뒤 다시 시도해 주세요." signedIn />;
    }
  }
  const { club, role } = preview.data;
  if (role) redirect(`/clubs/${encodeURIComponent(club.clubId)}`);

  return (
    <Shell actions={<LogoutButton />} width="narrow">
      <div className="invitation">
        <div className="club-head">
          <strong>{club.name}</strong>
          {club.description && <p className="lead">{club.description}</p>}
        </div>
        <p className="eyebrow">CLUB INVITATION</p>
        <ColorCard tone="green" title={`${club.name}에 가입할까요?`}>
          <p className="form-note">가입하면 이 동아리의 부원이 돼요. 공연에서 맡을 역할은 임원진이 따로 정해요.</p>
          <JoinForm token={token} />
        </ColorCard>
      </div>
    </Shell>
  );
}

function SignedOut({ token }: { token: string }) {
  return (
    <Shell width="narrow">
      <ColorCard tone="yellow" title="동아리 가입" mascot="envelope">
        <p className="form-note">
          동아리 임원진이 보낸 가입 링크예요. STAGE 계정으로 로그인하면 이 링크로 돌아와 동아리에 들어올 수 있어요.
        </p>
        <div className="member-actions">
          <form action={signInFirst.bind(null, token, "login")}>
            <button type="submit" className="button">로그인</button>
          </form>
          <form action={signInFirst.bind(null, token, "signup")}>
            <button type="submit" className="button button-quiet">계정 만들기</button>
          </form>
        </div>
      </ColorCard>
    </Shell>
  );
}

function Unusable({ text, signedIn }: { text: string; signedIn: boolean }) {
  return (
    <Shell actions={signedIn ? <LogoutButton /> : undefined} width="narrow">
      <div className="page-head">
        <h1>동아리 가입</h1>
        <p className="lead">{text}</p>
      </div>
      <p><Link href="/" className="button button-quiet">스튜디오 홈으로</Link></p>
    </Shell>
  );
}
