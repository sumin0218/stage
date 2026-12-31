import Link from "next/link";
import { AccountFrame, AccountIntro } from "../account-frame";
import { NotYet } from "../ui/form";
import { LoginForm } from "./login-form";

export const metadata = { title: "로그인 | STAGE Studio" };

// S077. Kakao and Google come after v0.8.0 (D26), so the page has only the email login.
export default function LoginPage() {
  return (
    <AccountFrame>
      <AccountIntro title="로그인" mascot="ticket">동아리 LIVE와 같은 STAGE 계정을 사용합니다.</AccountIntro>
      <LoginForm />
      <p className="s-link-line"><NotYet label="비밀번호 찾기" message="비밀번호 재설정은 준비 중입니다." /></p>
      <p className="s-link-line"><Link href="/signup" className="s-link">처음이세요? 계정 만들기</Link></p>
      <p className="s-link-line"><NotYet label="약관 및 안내" message="약관과 안내 문서는 준비 중입니다." /></p>
    </AccountFrame>
  );
}
