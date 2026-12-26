"use server";

import { redirect } from "next/navigation";
import { callApi } from "../lib/api";
import { forgetSession, sessionToken } from "../lib/cookies";

// Ends this browser's session only. Other devices stay signed in.
export async function logout() {
  const token = await sessionToken();
  if (token) await callApi("DELETE", "/studio/sessions/current", { token });
  await forgetSession();
  redirect("/");
}
