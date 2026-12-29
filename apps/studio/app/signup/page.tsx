import { readSignup } from "../../lib/cookies";
import { AccountFrame } from "../account-frame";
import { AccountStep, CodeStep, EmailStep, Steps } from "./steps";

export const metadata = { title: "계정 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-01 step 1. The step comes from the httpOnly sign-up cookies, so a reload stays on it.
export default async function SignupPage() {
  const signup = await readSignup();
  const step = !signup ? 1 : signup.verificationToken ? 3 : 2;
  return (
    <AccountFrame>
      <Steps current={step} />
      {!signup ? (
        <EmailStep />
      ) : signup.verificationToken ? (
        <AccountStep email={signup.email} />
      ) : (
        <CodeStep email={signup.email} />
      )}
    </AccountFrame>
  );
}
