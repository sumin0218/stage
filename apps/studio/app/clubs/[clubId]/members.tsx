"use client";

import { useActionState, useState } from "react";
import type { ClubMember, ClubRole } from "../../../lib/api";
import { clubRoles } from "../../../lib/labels";
import type { FormState } from "../../../lib/messages";
import { Done, Field, Notice, Submit } from "../../form-parts";
import { addMember, expelMember, handOver, setRole } from "./actions";

const empty: FormState = {};

export function AddMemberForm({ clubId }: { clubId: string }) {
  const [state, action, pending] = useActionState(addMember.bind(null, clubId), empty);
  return (
    <form action={action} className="stage-form">
      <Notice state={state} />
      <Done state={state} />
      <Field
        label="부원 이메일" name="email" type="email" autoComplete="off" required maxLength={254}
        hint="STAGE 계정을 만든 이메일만 추가할 수 있고, 추가한 계정은 부원이 돼요. 공연 당일 스태프도 부원으로 추가해요."
        defaultValue={state.error ? state.values?.email : undefined} error={state.fields?.email}
      />
      <Submit pending={pending} idle="부원 추가" busy="추가하는 중" />
    </form>
  );
}

// viewerRole is the signed-in account's role in this club. Officers see emails and expel members;
// the president also names officers and hands over (docs/architecture/contexts.md, 역할별 운영 API).
export function MemberList({ clubId, members, meId, viewerRole }: {
  clubId: string;
  members: ClubMember[];
  meId: string;
  viewerRole: ClubRole | undefined;
}) {
  return (
    <ul className="member-list">
      {members.map((member) => (
        <MemberRow
          key={member.accountId} clubId={clubId} member={member} self={member.accountId === meId} viewerRole={viewerRole}
        />
      ))}
    </ul>
  );
}

type Confirming = "hand-over" | "expel" | undefined;

function MemberRow({ clubId, member, self, viewerRole }: {
  clubId: string;
  member: ClubMember;
  self: boolean;
  viewerRole: ClubRole | undefined;
}) {
  const president = viewerRole === "PRESIDENT";
  const officer = president || viewerRole === "OFFICER";
  // What this viewer may do to this member. Nobody acts on the president or on themselves here.
  const canSetRole = president && !self && member.role !== "PRESIDENT";
  const canHandOver = president && member.role === "OFFICER";
  const canExpel = officer && member.role === "MEMBER";
  const nextRole = member.role === "OFFICER" ? "MEMBER" : "OFFICER";

  const [roleState, roleAction, rolePending] = useActionState(
    setRole.bind(null, clubId, member.accountId, nextRole),
    empty,
  );
  const [handState, handAction, handPending] = useActionState(handOver.bind(null, clubId, member.accountId), empty);
  const [expelState, expelAction, expelPending] = useActionState(expelMember.bind(null, clubId, member.accountId), empty);
  const [confirming, setConfirming] = useState<Confirming>(undefined);
  const pending = rolePending || handPending || expelPending;

  return (
    <li className="member">
      <div className="member-top">
        <span className="person-initial" aria-hidden="true">{Array.from(member.name)[0]}</span>
        <span className="member-name">{member.name}{self && " (나)"}</span>
        <span className="tag">{clubRoles[member.role]}</span>
      </div>
      {member.email && <span className="member-email email">{member.email}</span>}
      {(canSetRole || canHandOver || canExpel) && (
        <>
          <Notice state={roleState} />
          <Notice state={handState} />
          <Notice state={expelState} />
          {confirming === "hand-over" ? (
            <div className="confirm">
              <p className="form-note">
                {member.name}님에게 대표를 넘길까요? 넘기면 나는 임원진이 되고, 공연 만들기와 임원진 지정은
                {" "}{member.name}님이 해요.
              </p>
              <div className="member-actions">
                <form action={handAction}>
                  <button type="submit" className="button" disabled={pending} autoFocus>
                    {handPending ? "넘기는 중" : "넘기기"}
                  </button>
                </form>
                <button type="button" className="link-button" onClick={() => setConfirming(undefined)} disabled={pending}>
                  취소
                </button>
              </div>
            </div>
          ) : confirming === "expel" ? (
            <div className="confirm">
              <p className="form-note">
                {member.name}님을 동아리에서 방출할까요? 이 동아리 공연에서 맡은 공연 역할도 함께 해제돼요. 계정과 남긴
                기록은 그대로예요.
              </p>
              <div className="member-actions">
                <form action={expelAction}>
                  <button type="submit" className="button button-danger" disabled={pending} autoFocus>
                    {expelPending ? "방출하는 중" : "방출하기"}
                  </button>
                </form>
                <button type="button" className="link-button" onClick={() => setConfirming(undefined)} disabled={pending}>
                  취소
                </button>
              </div>
            </div>
          ) : (
            <div className="member-actions">
              {canSetRole && (
                <form action={roleAction}>
                  <button type="submit" className="link-button" disabled={pending}>
                    {rolePending ? "바꾸는 중" : member.role === "OFFICER" ? "임원진 해제" : "임원진으로 지정"}
                  </button>
                </form>
              )}
              {canHandOver && (
                <button type="button" className="link-button" onClick={() => setConfirming("hand-over")} disabled={pending}>
                  대표 넘기기
                </button>
              )}
              {canExpel && (
                <button type="button" className="link-button" onClick={() => setConfirming("expel")} disabled={pending}>
                  방출
                </button>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}
