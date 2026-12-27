"use client";

import { useActionState, useState } from "react";
import type { ClubMember, ClubRole } from "../../../lib/api";
import { clubRoles } from "../../../lib/labels";
import type { FormState } from "../../../lib/messages";
import { Done, Field, Notice, Submit } from "../../form-parts";
import { addMember, changeRole, removeMember } from "./actions";

const empty: FormState = {};

export function AddMemberForm({ clubId }: { clubId: string }) {
  const [state, action, pending] = useActionState(addMember.bind(null, clubId), empty);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      <Field
        label="구성원 이메일" name="email" type="email" autoComplete="off" required maxLength={254}
        hint="STAGE 계정을 만든 이메일만 추가할 수 있어요. 공연 당일 스태프도 구성원으로 추가해요."
        defaultValue={state.error ? state.values?.email : undefined} error={state.fields?.email}
      />
      <Submit pending={pending} idle="구성원 추가" busy="추가하는 중" />
    </form>
  );
}

export function MemberList({ clubId, members, meId, manage }: {
  clubId: string;
  members: ClubMember[];
  meId: string;
  manage: boolean;
}) {
  return (
    <ul className="member-list">
      {members.map((member) => (
        <MemberRow
          key={member.accountId} clubId={clubId} member={member} self={member.accountId === meId} manage={manage}
        />
      ))}
    </ul>
  );
}

function MemberRow({ clubId, member, self, manage }: {
  clubId: string;
  member: ClubMember;
  self: boolean;
  manage: boolean;
}) {
  const nextRole: ClubRole = member.role === "ADMIN" ? "MEMBER" : "ADMIN";
  const [roleState, roleAction, rolePending] = useActionState(
    changeRole.bind(null, clubId, member.accountId, nextRole),
    empty,
  );
  const [removeState, removeAction, removePending] = useActionState(
    removeMember.bind(null, clubId, member.accountId, self),
    empty,
  );
  const [confirming, setConfirming] = useState(false);
  const pending = rolePending || removePending;

  return (
    <li className="member">
      <div className="member-top">
        <span className="member-name">{member.name}{self && " (나)"}</span>
        <span className="tag">{clubRoles[member.role]}</span>
      </div>
      <span className="member-email email">{member.email}</span>
      {manage && (
        <>
          <Notice state={roleState} />
          <Notice state={removeState} />
          {confirming ? (
            <div className="confirm">
              <p className="form-note">
                {self ? "동아리에서 나갈까요?" : `${member.name}님을 동아리에서 제외할까요?`} 이 동아리 공연에서 맡은 공연
                역할도 함께 회수돼요. 계정과 남긴 기록은 그대로예요.
              </p>
              <div className="member-actions">
                <form action={removeAction}>
                  <button type="submit" className="button button-danger" disabled={pending} autoFocus>
                    {removePending ? "제외하는 중" : "제외하기"}
                  </button>
                </form>
                <button type="button" className="link-button" onClick={() => setConfirming(false)} disabled={pending}>
                  취소
                </button>
              </div>
            </div>
          ) : (
            <div className="member-actions">
              <form action={roleAction}>
                <button type="submit" className="link-button" disabled={pending}>
                  {rolePending ? "바꾸는 중" : member.role === "ADMIN" ? "관리자 해제" : "관리자로 지정"}
                </button>
              </form>
              <button type="button" className="link-button" onClick={() => setConfirming(true)} disabled={pending}>
                제외
              </button>
            </div>
          )}
        </>
      )}
    </li>
  );
}
