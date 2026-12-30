import Link from "next/link";
import { AccountFrame, AccountIntro } from "../account-frame";
import { SocialChoices } from "../social-choices";
import { LoginForm } from "./login-form";

export const metadata = { title: "로그인 | STAGE Studio" };

export default function LoginPage() {
  return (
    <AccountFrame>
      <AccountIntro title="로그인" mascot="ticket">동아리 LIVE와 같은 STAGE 계정을 사용해요.</AccountIntro>
      <SocialChoices />
      <LoginForm />
      <details className="account-help"><summary>비밀번호 찾기</summary><p>비밀번호 재설정을 준비하고 있어요.</p></details>
      <p className="form-links"><Link href="/signup">처음이세요? 계정 만들기</Link></p>
    </AccountFrame>
  );
}
