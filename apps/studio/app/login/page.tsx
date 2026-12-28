import { ColorCard } from "@stage/ui";
import Link from "next/link";
import { Shell } from "../shell";
import { LoginForm } from "./login-form";

export const metadata = { title: "로그인 | STAGE Studio" };

export default function LoginPage() {
  return (
    <Shell width="narrow">
      <ColorCard tone="blue" title="로그인" mascot="ticket">
        <p className="form-note">동아리 공연을 준비하는 STAGE 계정으로 로그인하세요.</p>
        <LoginForm />
      </ColorCard>
      <p className="form-links">계정이 없나요? <Link href="/signup">계정 만들기</Link></p>
    </Shell>
  );
}
