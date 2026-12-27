import { redirect } from "next/navigation";
import type { ApiResult } from "./api";
import { sessionToken } from "./cookies";

// Pages and actions that need a signed-in account. Without a session cookie, or when the API says
// the session has ended, the user goes to login. Roles are not known here: the API checks them.
export async function requireToken(): Promise<string> {
  const token = await sessionToken();
  if (!token) redirect("/login");
  return token;
}

export function leaveIfSignedOut(result: ApiResult<unknown>) {
  if (!result.ok && result.problem.code === "UNAUTHENTICATED") redirect("/login");
}
