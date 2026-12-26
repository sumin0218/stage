"use client";

import { useActionState } from "react";
import type { FormState } from "../lib/messages";
import { logout } from "./actions";

export function LogoutButton() {
  const [state, action, pending] = useActionState(logout, {} as FormState);
  return (
    <form action={action} className="header-form">
      <button type="submit" className="link-button" disabled={pending}>
        {pending ? "로그아웃하는 중" : "로그아웃"}
      </button>
      {state.error && <span role="alert" className="header-alert">{state.error}</span>}
    </form>
  );
}
