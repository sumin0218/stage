import { notFound } from "next/navigation";
import { callApi, type AdminClubApplication, type ApiResult } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";

// One application for S180 and S181. Anyone who is not a STAGE admin sees a page that does not exist.
export async function loadApplication(applicationId: string): Promise<ApiResult<AdminClubApplication>> {
  const token = await requireToken();
  const result = await callApi<AdminClubApplication>(
    "GET", `/admin/club-applications/${encodeURIComponent(applicationId)}`, { token },
  );
  leaveIfSignedOut(result);
  if (!result.ok && ["FORBIDDEN", "NOT_FOUND", "VALIDATION_FAILED"].includes(result.problem.code)) notFound();
  return result;
}
