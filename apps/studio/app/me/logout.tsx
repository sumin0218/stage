"use client";

import { useActionState } from "react";
import type { FormState } from "../../lib/messages";
import { logout } from "../actions";

// 로그아웃 under the rows of 마이 (S083), a quiet text button as in the mockup.
export function MeLogout() {
  const [state, action, pending] = useActionState(logout, {} as FormState);
  return (
    <form action={action} className="s-out">
      <button type="submit" disabled={pending}>{pending ? "로그아웃하는 중" : "로그아웃"}</button>
      {state.error && <p role="alert" className="s-field-error">{state.error}</p>}
    </form>
  );
}
