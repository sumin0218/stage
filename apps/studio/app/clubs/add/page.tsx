import { callApi, type Me } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { FlowFrame, Mascot } from "../../ui/flow";
import { Tile } from "../../ui/tile";

export const metadata = { title: "동아리 추가 | STAGE Studio" };
export const dynamic = "force-dynamic";

// S109: two ways into a club. 기존 동아리 가입 takes the join link an officer sent (S110, UC-29);
// 새 동아리 등록 applies for a new club after the school email check (S092, UC-30).
export default async function AddClub() {
  const token = await requireToken();
  const me = await callApi<Me>("GET", "/studio/me", { token });
  leaveIfSignedOut(me);
  return (
    <FlowFrame me={me.ok ? me.data : undefined} title="동아리 추가" back="/">
      <div className="s-flow">
        <Mascot name="invite" />
        <h2 id="add-club">어떻게 시작하시겠습니까?</h2>
        <nav className="s-tiles" aria-labelledby="add-club">
          <Tile href="/join" title="기존 동아리 가입" note="임원진이 보낸 링크로 합류합니다." />
          <Tile href="/clubs/apply" title="새 동아리 등록" note="학교 메일 인증 후 승인을 신청합니다." />
        </nav>
      </div>
    </FlowFrame>
  );
}
