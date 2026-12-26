import { Shell } from "../shell";
import { LoginForm } from "./login-form";

export const metadata = { title: "로그인 | STAGE Studio" };

export default function LoginPage() {
  return (
    <Shell>
      <h1>로그인</h1>
      <p className="lead">공연 운영에 쓰는 STAGE 계정으로 로그인하세요.</p>
      <LoginForm />
    </Shell>
  );
}
