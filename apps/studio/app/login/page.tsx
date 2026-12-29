import Link from "next/link";
import { AccountFrame, AccountIntro } from "../account-frame";
import { LoginForm } from "./login-form";

export const metadata = { title: "로그인 | STAGE Studio" };

export default function LoginPage() {
  return (
    <AccountFrame>
      <AccountIntro title="로그인" mascot="ticket">동아리 공연을 준비하는 STAGE 계정으로 로그인하세요.</AccountIntro>
      <LoginForm />
      <p className="form-links">처음이세요? <Link href="/signup">계정 만들기</Link></p>
    </AccountFrame>
  );
}
