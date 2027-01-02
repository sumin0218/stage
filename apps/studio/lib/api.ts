import type { ErrorCode, Schemas, StudioProblem } from "@stage/api-client";
import { headers } from "next/headers";

// The studio calls the API from its own server only (docs/architecture/api.md, 인증과 권한).
// Tokens travel here in the Authorization header and never reach browser code.

export type Session = Schemas["Session"];
export type Me = Schemas["Me"];
export type EmailVerificationStarted = Schemas["EmailVerificationStarted"];
export type VerificationToken = Schemas["VerificationToken"];
export type Club = Schemas["Club"];
export type ClubMember = Schemas["ClubMember"];
export type ClubMemberList = Schemas["ClubMemberList"];
export type StudioArtist = Schemas["StudioArtist"];
export type MyArtist = Schemas["MyArtist"];
export type ArtistCreateRequest = Schemas["ArtistCreateRequest"];
export type ArtistUpdateRequest = Schemas["ArtistUpdateRequest"];
export type ClubRole = Schemas["ClubRole"];
export type ClubGenre = Schemas["ClubGenre"];
export type StudioShow = Schemas["StudioShow"];
export type ShowPage = Schemas["ShowPage"];
export type ShowRole = Schemas["ShowRole"];
export type ParticipantRole = Schemas["ParticipantRole"];
export type ShowParticipant = Schemas["ShowParticipant"];
export type ShowStatus = Schemas["ShowStatus"];
export type ShowPhase = Schemas["ShowPhase"];
export type TicketingMode = Schemas["TicketingMode"];
export type MyClubApplication = Schemas["MyClubApplication"];
export type AdminClubApplication = Schemas["AdminClubApplication"];
export type ClubApplicationStatus = Schemas["ClubApplicationStatus"];
export type AdminClub = Schemas["AdminClub"];
export type Campus = Schemas["Campus"];
export type Region = Schemas["Region"];
export type AdminSchool = Schemas["AdminSchool"];
export type AdminSchoolDetail = Schemas["AdminSchoolDetail"];
export type Department = Schemas["Department"];
export type AccountProfile = Schemas["AccountProfile"];
export type PhoneVerificationStarted = Schemas["PhoneVerificationStarted"];
export type ClubJoinLink = Schemas["ClubJoinLink"];
export type ClubJoinLinkCreated = Schemas["ClubJoinLinkCreated"];
export type ClubJoinLinkPreview = Schemas["ClubJoinLinkPreview"];
export type ClubJoinResult = Schemas["ClubJoinResult"];
export type MyClub = Schemas["MyClub"];
export type ShowArtist = Schemas["ShowArtist"];
export type Inventory = Schemas["Inventory"];
export type InventorySaveRequest = Schemas["InventorySaveRequest"];
export type TicketType = Schemas["TicketType"];

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; problem: StudioProblem; retryAfter?: number };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

const baseUrl = () => process.env.STAGE_API_URL ?? "http://127.0.0.1:8080";

// Path segments come from the page address and from arguments that server actions get back from the
// browser. Callers encode each one, which keeps "/", "?" and "#" out, but "." and ".." stay as they are
// and URL parsing would follow them to another API path, as it does "%2e". Such a path is not sent.
const dotSegment = /^(?:\.|%2e){1,2}$/i;
const hasDotSegment = (path: string) => path.split(/[?#]/)[0]!.split("/").some((segment) => dotSegment.test(segment));

function failure(code: ErrorCode, status: number, retryAfter?: number): ApiResult<never> {
  return { ok: false, status, problem: { code, title: "", status }, retryAfter };
}

export async function callApi<T>(
  method: Method,
  path: string,
  options: { body?: unknown; image?: File; token?: string } = {},
): Promise<ApiResult<T>> {
  const requestHeaders: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) requestHeaders["content-type"] = "application/json";
  if (options.image) requestHeaders["content-type"] = options.image.type || "image/octet-stream";
  if (options.token) requestHeaders.authorization = `Bearer ${options.token}`;
  // Login and text throttling key on the client address (R65). The API believes this header only from the
  // addresses in its TRUST_PROXY, so the proxy in front of the studio has to set it.
  const forwardedFor = (await headers()).get("x-forwarded-for");
  if (forwardedFor) requestHeaders["x-forwarded-for"] = forwardedFor;

  if (hasDotSegment(path)) return failure("VALIDATION_FAILED", 400);

  let response: Response;
  try {
    response = await fetch(new URL(path, baseUrl()), {
      method,
      headers: requestHeaders,
      body: options.image ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return failure("SERVICE_UNAVAILABLE", 503);
  }

  if (response.ok) {
    const data = response.status === 204 ? undefined : await response.json();
    return { ok: true, status: response.status, data: data as T };
  }
  const retryAfter = Number(response.headers.get("retry-after")) || undefined;
  try {
    const problem = (await response.json()) as StudioProblem;
    if (typeof problem?.code === "string") return { ok: false, status: response.status, problem, retryAfter };
  } catch {
    // Not a problem body: treated like any other server failure below.
  }
  return failure("INTERNAL_ERROR", response.status, retryAfter);
}
