import { readSignup } from "../../lib/cookies";
import { AccountFrame, AccountSteps } from "../account-frame";
import { AccountStep, CodeStep, EmailStep } from "./steps";

export const metadata = { title: "계정 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-01, S078–S080. The step comes from the httpOnly sign-up cookies, so a reload stays on it.
export default async function SignupPage() {
  const signup = await readSignup();
  const step = !signup ? 1 : signup.verificationToken ? 3 : 2;
  return (
    <AccountFrame login="pc">
      <AccountSteps current={step} />
      {!signup ? (
        <EmailStep />
      ) : signup.verificationToken ? (
        <AccountStep />
      ) : (
        <CodeStep email={signup.email} />
      )}
    </AccountFrame>
  );
}
