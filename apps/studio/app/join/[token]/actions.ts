"use server";

import { redirect } from "next/navigation";
import { callApi, type ClubJoinResult } from "../../../lib/api";
import { rememberReturnTo, sessionToken } from "../../../lib/cookies";
import { commonFailure, unexpected, type FormState } from "../../../lib/messages";
import { tokenShape, unusable } from "./texts";

// UC-29. Without an account the user logs in or makes one first (UC-01). The page to come back to
// stays in an httpOnly cookie, never in the login address.
export async function signInFirst(token: string, to: "login" | "signup"): Promise<never> {
  if (tokenShape.test(token)) await rememberReturnTo(`/join/${token}`);
  redirect(to === "login" ? "/login" : "/signup");
}

// Joining makes the account a member. A member already keeps its role, so either way the club opens.
export async function joinClub(token: string): Promise<FormState> {
  const session = await sessionToken();
  if (!session) return signInFirst(token, "login");
  const result = await callApi<ClubJoinResult>("POST", "/studio/join-links/join", { token: session, body: { token } });
  if (result.ok) redirect(`/clubs/${encodeURIComponent(result.data.club.clubId)}`);
  switch (result.problem.code) {
    case "UNAUTHENTICATED":
      return signInFirst(token, "login");
    case "JOIN_LINK_DISABLED":
      return { error: `${unusable.off.title}. ${unusable.off.text}` };
    case "NOT_FOUND":
    case "VALIDATION_FAILED":
      return { error: `${unusable.unknown.title}. ${unusable.unknown.text}` };
    default:
      return commonFailure(result, {}) ?? unexpected();
  }
}
