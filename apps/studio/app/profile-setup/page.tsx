import { redirect } from "next/navigation";
import { callApi, type AccountProfile } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { readPhoneCheck } from "../../lib/cookies";
import { formatPhone } from "../../lib/profile";
import { AccountFrame } from "../account-frame";
import { ProfileSetupForm } from "./form";
import { safeNext } from "./next";

export const metadata = { title: "프로필 설정 | STAGE Studio" };
export const dynamic = "force-dynamic";

// 보완 필요 (ADR 0018): an account without a confirmed phone or a birth date comes here after login. It
// can go on without finishing, but booking and invitation links ask for both (#35). The form is S080's
// without the password.
export default async function ProfileSetupPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const token = await requireToken();
  const next = safeNext((await searchParams).next);
  const result = await callApi<AccountProfile>("GET", "/studio/me/profile", { token });
  leaveIfSignedOut(result);
  if (result.ok && !result.data.needsProfileSetup) redirect(next);
  const profile = result.ok ? result.data : undefined;
  // A number confirmed before a reload stays confirmed while its token lasts.
  const check = await readPhoneCheck();
  const verifiedPhone = check?.phoneToken ? check.phone : profile?.phone ?? undefined;
  return (
    <AccountFrame back={next}>
      <ProfileSetupForm
        next={next}
        failed={!result.ok}
        name={profile?.name ?? ""}
        birthDate={profile?.birthDate ?? undefined}
        verifiedPhone={verifiedPhone ? formatPhone(verifiedPhone) : undefined}
        school={
          profile?.school
            ? { campusId: profile.school.campusId, name: profile.school.name, department: profile.school.department, admissionYear: profile.school.admissionYear }
            : null
        }
      />
    </AccountFrame>
  );
}
