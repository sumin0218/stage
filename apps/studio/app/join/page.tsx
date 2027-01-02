import { callApi, type Me } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { FlowFrame } from "../ui/flow";
import { LinkForm } from "./link-form";

export const metadata = { title: "가입 링크 입력 | STAGE Studio" };
export const dynamic = "force-dynamic";

// S110 (UC-29): the join address typed or pasted, for someone who got it outside a tap. Reached from
// 동아리 추가 (S109).
export default async function JoinLinkEntry() {
  const token = await requireToken();
  const me = await callApi<Me>("GET", "/studio/me", { token });
  leaveIfSignedOut(me);
  return (
    <FlowFrame me={me.ok ? me.data : undefined} title="가입 링크 입력" back="/clubs/add">
      <div className="s-flow">
        <h2>초대받은 동아리</h2>
        <p>운영진이 공유한 가입 주소를 입력하세요.</p>
        <LinkForm />
      </div>
    </FlowFrame>
  );
}
