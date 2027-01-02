"use client";

import { useActionState } from "react";
import type { Campus } from "../../../../../lib/api";
import type { FormState } from "../../../../../lib/messages";
import { Labeled, Notice, Submit } from "../../../../ui/form";
import { linkCampus } from "./actions";

const empty: FormState = {};

// S184: every campus, by school and campus name. The list is the public data's, about 420 campuses.
export function CampusLinkForm({ clubId, campuses, selected }: { clubId: string; campuses: Campus[]; selected: string }) {
  const [state, action, pending] = useActionState(linkCampus.bind(null, clubId), empty);
  const value = state.values?.campusId ?? selected;
  return (
    <form action={action} className="a-section a-section-tight" aria-label="학교 연결">
      <Labeled label="학교" error={state.fields?.campusId}>
        {(described) => (
          <select
            key={value} className="s-input" name="campusId" required defaultValue={value}
            aria-invalid={state.fields?.campusId ? true : undefined} aria-describedby={described}
          >
            <option value="" disabled>학교를 골라 주세요</option>
            {campuses.map((campus) => <option key={campus.campusId} value={campus.campusId}>{campus.name}</option>)}
          </select>
        )}
      </Labeled>
      <Notice state={state} />
      {state.done && <p role="status" className="a-done">{state.done}</p>}
      <Submit pending={pending} idle="연결 저장" busy="저장하는 중" />
    </form>
  );
}
