"use client";

import { useActionState, useState } from "react";
import type { ParticipantRole, ShowParticipant } from "../../../../lib/api";
import { showRoles } from "../../../../lib/labels";
import { isOfficer } from "../../../../lib/roles";
import type { FormState } from "../../../../lib/messages";
import { Choices, Done, Notice, SelectField, Submit } from "../../../form-parts";
import { changeLead, grantRole, removeRole } from "./actions";

const empty: FormState = {};

export interface MemberOption {
  value: string;
  label: string;
}

// What a role lets its holder do, as the take-back confirmation says it (D10).
const roleScope: Record<ParticipantRole, string> = {
  STAFF: "이 공연의 진행과 검표를",
  ARTIST: "아티스트로 이 공연의 정보와 미리보기를 보는 일을",
};

export function ParticipantList({ showId, participants, meId }: {
  showId: string;
  participants: ShowParticipant[];
  meId: string;
}) {
  return (
    <ul className="member-list">
      {participants.map((participant) => (
        <ParticipantRow key={participant.accountId} showId={showId} participant={participant} self={participant.accountId === meId} />
      ))}
    </ul>
  );
}

function ParticipantRow({ showId, participant, self }: { showId: string; participant: ShowParticipant; self: boolean }) {
  // The lead is not taken back here; the president changes it below (R3). An officer is staff in every
  // show, so its staff role is not taken back either (D48, R55).
  const officer = isOfficer(participant.clubRole);
  const removable = participant.roles.filter(
    (role): role is ParticipantRole => role !== "LEAD" && !(officer && role === "STAFF"),
  );
  const [confirming, setConfirming] = useState<ParticipantRole | undefined>(undefined);
  // Once the role is gone the page is drawn again and the confirmation closes.
  const open = confirming && removable.includes(confirming) ? confirming : undefined;
  return (
    <li className="member">
      <div className="member-top">
        <span className="person-initial" aria-hidden="true">{Array.from(participant.name)[0]}</span>
        <span className="member-name">{participant.name}{self && " (나)"}</span>
        <span className="tags">
          <span className="sr-only">공연 역할: </span>
          {participant.roles.map((role) => <span key={role} className="tag">{showRoles[role]}</span>)}
        </span>
      </div>
      <span className="member-email email">{participant.email}</span>
      {officer && <span className="field-hint">임원진이라 모든 공연의 스태프예요.</span>}
      {removable.length > 0 && (
        open ? (
          <RemoveConfirm
            showId={showId} participant={participant} role={open} onCancel={() => setConfirming(undefined)}
          />
        ) : (
          <div className="member-actions">
            {removable.map((role) => (
              <button key={role} type="button" className="link-button" onClick={() => setConfirming(role)}>
                {showRoles[role]} 해제
              </button>
            ))}
          </div>
        )
      )}
    </li>
  );
}

function RemoveConfirm({ showId, participant, role, onCancel }: {
  showId: string;
  participant: ShowParticipant;
  role: ParticipantRole;
  onCancel: () => void;
}) {
  const [state, action, pending] = useActionState(removeRole.bind(null, showId, participant.accountId, role), empty);
  return (
    <div className="confirm">
      <Notice state={state} />
      <p className="form-note">
        {participant.name}님의 {showRoles[role]} 역할을 해제할까요? 해제하면 다음 요청부터 {roleScope[role]} 할 수 없어요.
      </p>
      <div className="member-actions">
        <form action={action}>
          <button type="submit" className="button button-danger" disabled={pending} autoFocus>
            {pending ? "해제하는 중" : "해제하기"}
          </button>
        </form>
        <button type="button" className="link-button" onClick={onCancel} disabled={pending}>취소</button>
      </div>
    </div>
  );
}

const roleChoices = [
  { value: "STAFF", label: showRoles.STAFF, hint: "공연 당일 진행 버튼과 검표를 맡아요." },
  { value: "ARTIST", label: showRoles.ARTIST, hint: "무대에 서는 부원이에요. 공연 정보와 미리보기를 봐요." },
];

// Officers give the staff or artist role to a member of the club. One member may hold both (D10).
export function GrantRoleForm({ showId, members }: { showId: string; members: MemberOption[] }) {
  const [state, action, pending] = useActionState(grantRole.bind(null, showId), empty);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      <SelectField label="구성원" name="accountId" options={members} required error={state.fields?.accountId} />
      <Choices legend="역할" name="role" choices={roleChoices} required defaultValue="STAFF" error={state.fields?.role} />
      <Submit pending={pending} idle="역할 주기" busy="주는 중" />
    </form>
  );
}

// The president hands the lead to another member of the club (R38).
export function ChangeLeadForm({ showId, leadName, members }: { showId: string; leadName: string; members: MemberOption[] }) {
  const [state, action, pending] = useActionState(changeLead.bind(null, showId), empty);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      <SelectField
        label="새 공연 대표" name="accountId" options={members} required error={state.fields?.accountId}
        hint={`바꾸면 ${leadName}님은 공연 대표 역할만 잃고, 스태프나 아티스트 역할은 그대로예요.`}
      />
      <Submit pending={pending} idle="공연 대표 바꾸기" busy="바꾸는 중" />
    </form>
  );
}
