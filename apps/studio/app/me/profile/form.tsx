"use client";

import { useActionState, useState } from "react";
import type { FormState } from "../../../lib/messages";
import type { PickedSchool } from "../../../lib/profile";
import { BirthDateField, PhoneField, SchoolPicker, type PhoneStatus } from "../../profile-fields";
import { Field, Notice, Submit } from "../../ui/form";
import { saveMyProfile } from "../actions";

const empty: FormState = {};

// The fields of S084: 기본 정보 (본명, 휴대전화 번호, 생년월일), 학교 정보 and the privacy note.
export function MyProfileForm({ name, birthDate, savedPhone, verifiedPhone, school }: {
  name: string;
  birthDate?: string;
  savedPhone: string;
  verifiedPhone?: string;
  school: PickedSchool | null;
}) {
  const [state, action, pending] = useActionState(saveMyProfile, empty);
  const [phoneStatus, setPhoneStatus] = useState<PhoneStatus>(verifiedPhone ? "verified" : "idle");
  const [phoneRound, setPhoneRound] = useState(0);
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.phoneReset) {
      setPhoneRound(phoneRound + 1);
      setPhoneStatus("idle");
    }
  }
  return (
    <form action={action} className="s-profile" aria-label="내 프로필">
      <Notice state={state} />
      <input type="hidden" name="savedPhone" value={savedPhone} />
      <fieldset>
        <legend>기본 정보</legend>
        <Field
          label="본명" name="name" autoComplete="name" required maxLength={50} placeholder="이름"
          defaultValue={state.values?.name ?? name} error={state.fields?.name}
        />
        <PhoneField
          key={phoneRound} mode="account" verifiedPhone={state.phoneReset || phoneRound > 0 ? undefined : verifiedPhone}
          onStatus={setPhoneStatus}
        />
        {state.fields?.phone && <span className="s-field-error">{state.fields.phone}</span>}
        {phoneStatus === "verified" && <input type="hidden" name="phoneVerified" value="1" />}
        <BirthDateField defaultValue={state.values?.birthDate ?? birthDate} error={state.fields?.birthDate} />
      </fieldset>
      <fieldset>
        <legend>학교 정보</legend>
        <SchoolPicker initial={school} />
      </fieldset>
      <p className="s-privacy">
        전화번호는 본인과, 내가 예매한 공연의 운영진만 볼 수 있습니다. 생년월일은 본인만 봅니다. 학교·학과·학번은 소속 동아리 안에서 보입니다.
      </p>
      <Submit pending={pending} idle="프로필 저장" busy="저장하는 중" />
    </form>
  );
}
