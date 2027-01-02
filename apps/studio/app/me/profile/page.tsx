import { callApi, type AccountProfile, type Me } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { readPhoneCheck } from "../../../lib/cookies";
import { formatPhone } from "../../../lib/profile";
import { Face, LocalHead, StudioHead } from "../../ui/studio-head";
import { changeMyPhoto } from "../actions";
import { PhotoPicker } from "../photo";
import { MyProfileForm } from "./form";
import "../../account-frame.css";
import "../me.css";

export const metadata = { title: "프로필 수정 | STAGE Studio" };
export const dynamic = "force-dynamic";

// S084 and S085 프로필 수정: the account picture with 이미지 선택, then the account profile (D26) that LIVE
// and STUDIO share. The phone is confirmed again when it changes (D49); the school is picked as on S080 (D36).
export default async function MyProfilePage() {
  const token = await requireToken();
  const [profileResult, meResult] = await Promise.all([
    callApi<AccountProfile>("GET", "/studio/me/profile", { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  leaveIfSignedOut(profileResult);
  leaveIfSignedOut(meResult);
  const me = meResult.ok ? meResult.data : undefined;
  const profile = profileResult.ok ? profileResult.data : undefined;
  // A number confirmed before a reload stays confirmed while its token lasts.
  const check = await readPhoneCheck();
  const verifiedPhone = check?.phoneToken ? check.phone : profile?.phone ?? undefined;
  const name = profile?.name ?? me?.account.name ?? "";
  return (
    <div className="s-app s-me">
      <StudioHead me={me} />
      <LocalHead title="프로필 수정" back="/me" end={<Face me={me} className="s-face s-local-face" />} />
      <main className="s-mp">
        <div className="s-mp-head">
          <h2>내 프로필</h2>
          <p>LIVE와 STUDIO에 함께 적용됩니다.</p>
          <span className="s-big-pic">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs from the API */}
            {profile?.photoUrl ? <img src={profile.photoUrl} alt="현재 프로필 사진" /> : <b aria-hidden="true">{name.slice(0, 1)}</b>}
          </span>
          <PhotoPicker change={changeMyPhoto} hasPhoto={Boolean(profile?.photoUrl)} what="프로필 사진" />
        </div>
        <div className="s-mp-form">
          {profile ? (
            <MyProfileForm
              name={profile.name}
              birthDate={profile.birthDate ?? undefined}
              savedPhone={profile.phone ? formatPhone(profile.phone) : ""}
              verifiedPhone={verifiedPhone ? formatPhone(verifiedPhone) : undefined}
              school={
                profile.school
                  ? { campusId: profile.school.campusId, name: profile.school.name, department: profile.school.department, admissionYear: profile.school.admissionYear }
                  : null
              }
            />
          ) : (
            <p role="alert" className="s-notice">프로필을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.</p>
          )}
        </div>
      </main>
    </div>
  );
}
