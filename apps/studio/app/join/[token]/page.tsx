import Link from "next/link";
import { redirect } from "next/navigation";
import { callApi, type ClubJoinLinkPreview, type Me } from "../../../lib/api";
import { sessionToken } from "../../../lib/cookies";
import { AccountHeader } from "../../account-frame";
import { FlowFrame, Mascot } from "../../ui/flow";
import { signInFirst } from "./actions";
import { JoinForm } from "./join-form";
import { tokenShape, unusable, type Unusable } from "./texts";

// The address carries the link's token, so no page reached from here is told where the user came from.
export const metadata = { title: "초대 수락 | STAGE Studio", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

// UC-29 for the one who got the link, in the confirmed mockup (S099, S101). Without a session the page
// offers login and sign-up and comes back here after either. With one, a member goes straight to the
// club, and anyone else sees which club the link opens before joining (S099). A link turned off, or no
// link at all, says so (S101).
export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await sessionToken();
  if (!session) return tokenShape.test(token) ? <SignedOut token={token} /> : <Ended why="unknown" />;

  const me = await callApi<Me>("GET", "/studio/me", { token: session });
  // The session has ended: logging in again comes back here.
  if (!me.ok && me.problem.code === "UNAUTHENTICATED") return <SignedOut token={token} />;
  const account = me.ok ? me.data : undefined;
  if (!tokenShape.test(token)) return <Ended me={account} why="unknown" />;

  const preview = await callApi<ClubJoinLinkPreview>("POST", "/studio/join-links/lookup", {
    token: session,
    body: { token },
  });
  if (!preview.ok) {
    switch (preview.problem.code) {
      case "UNAUTHENTICATED":
        return <SignedOut token={token} />;
      case "JOIN_LINK_DISABLED":
        return <Ended me={account} why="off" />;
      case "NOT_FOUND":
      case "VALIDATION_FAILED":
        return <Ended me={account} why="unknown" />;
      default:
        return <Ended me={account} why="down" />;
    }
  }
  const { club, role } = preview.data;
  if (role) redirect(`/clubs/${encodeURIComponent(club.clubId)}`);

  // S099
  return (
    <FlowFrame me={account} title="초대 수락" back="/">
      <div className="s-flow">
        <Mascot name="invite" />
        <h2>{club.name}에 초대받았습니다</h2>
        <p>가입하면 부원으로 참여합니다.</p>
        <JoinForm token={token} />
        <p className="s-link-line"><Link href="/" className="s-link">나중에 하기</Link></p>
      </div>
    </FlowFrame>
  );
}

// S099 before login. Which club the link opens is read only with a session, so the page names none yet.
function SignedOut({ token }: { token: string }) {
  return (
    <div className="s-app">
      <AccountHeader back="/" login="pc" />
      <main>
        <div className="s-flow">
          <Mascot name="invite" />
          <h2>동아리에 초대받았습니다</h2>
          <p>로그인하면 이 링크로 돌아와 부원으로 가입합니다.</p>
          <form action={signInFirst.bind(null, token, "login")}>
            <button type="submit" className="s-cta">로그인하고 가입하기</button>
          </form>
          <form action={signInFirst.bind(null, token, "signup")} className="s-link-line">
            <button type="submit" className="s-link">계정 만들기</button>
          </form>
        </div>
      </main>
    </div>
  );
}

// S101: the link cannot be used. Without a session the top is the one before login, which has its own back.
function Ended({ me, why }: { me?: Me; why: Unusable }) {
  const page = (
    <div className="s-pair">
      <div>
        <h2 className="s-pair-title s-pair-lead">{unusable[why].title}</h2>
        <p className="s-sub">{unusable[why].text}</p>
        <Mascot name="invite" at="end" />
      </div>
      <div className="s-pair-end">
        <Link href="/" className="s-cta">스튜디오 홈</Link>
      </div>
    </div>
  );
  if (me) return <FlowFrame me={me} title="링크 비활성" back="/" tag>{page}</FlowFrame>;
  return (
    <div className="s-app">
      <AccountHeader back="/" login="pc" />
      <main>{page}</main>
    </div>
  );
}
