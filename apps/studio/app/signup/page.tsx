import { readSignup } from "../../lib/cookies";
import { Shell } from "../shell";
import { AccountStep, CodeStep, EmailStep } from "./steps";

export const metadata = { title: "계정 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-01 step 1. The step comes from the httpOnly sign-up cookies, so a reload stays on it.
export default async function SignupPage() {
  const signup = await readSignup();
  return (
    <Shell>
      <h1>계정 만들기</h1>
      <p className="lead">동아리 운영진과 스태프가 쓰는 계정이에요. 관객은 계정 없이 예매해요.</p>
      {!signup ? (
        <EmailStep />
      ) : signup.verificationToken ? (
        <AccountStep email={signup.email} />
      ) : (
        <CodeStep email={signup.email} />
      )}
    </Shell>
  );
}
