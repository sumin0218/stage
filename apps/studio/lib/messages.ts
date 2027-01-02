import type { ApiResult } from "./api";

// What a form shows after an action. Errors are picked by code, never by the API's title text.
export interface FormState {
  error?: string;
  // Shown after a success that keeps the user on the page.
  done?: string;
  fields?: Record<string, string>;
  // What the user typed, put back after the form resets. Never a password or a code.
  values?: Record<string, string>;
  // Shown with the error: the email already has an account, so login is the way on.
  loginHint?: boolean;
  // Shown with the error: the code or token can no longer be used, so a new code is the way on.
  resendHint?: boolean;
  // The phone token can no longer be used: the phone row starts over (D49).
  phoneReset?: boolean;
}

type Failure = Extract<ApiResult<unknown>, { ok: false }>;

export function waitText(seconds: number | undefined): string {
  if (!seconds || seconds < 60) return `${Math.max(1, seconds ?? 60)}초`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}분`;
  return `${Math.ceil(seconds / 3600)}시간`;
}

// Messages for failures every form can meet. Returns undefined for codes the form handles itself.
export function commonFailure(result: Failure, fieldNames: Record<string, string>): FormState | undefined {
  const { problem } = result;
  switch (problem.code) {
    case "VALIDATION_FAILED": {
      const fields: Record<string, string> = {};
      for (const error of problem.errors ?? []) {
        const label = fieldNames[error.field];
        if (label) fields[error.field] = label;
      }
      return { error: "입력한 내용을 확인해 주세요.", fields };
    }
    case "RATE_LIMITED":
      return { error: `요청이 많습니다. ${waitText(result.retryAfter)} 뒤 다시 시도해 주세요.` };
    case "SERVICE_UNAVAILABLE":
    case "INTERNAL_ERROR":
      return { error: "지금은 처리할 수 없습니다. 잠시 뒤 다시 시도해 주세요." };
    default:
      return undefined;
  }
}

export function unexpected(): FormState {
  return { error: "처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요." };
}

export const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};
