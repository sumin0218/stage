import type { components, paths } from "./schema";

export type { components, paths } from "./schema";

export type Health = paths["/actuator/health"]["get"]["responses"][200]["content"]["application/json"];
export type Schemas = components["schemas"];
export type StudioProblem = Schemas["StudioProblem"];
export type ErrorCode = Schemas["ErrorCode"];

export async function isApiReady(baseUrl = "http://127.0.0.1:8080"): Promise<boolean> {
  try {
    const response = await fetch(new URL("/actuator/health", baseUrl), {
      cache: "no-store", signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return false;
    const health: Health = await response.json();
    return health.status === "UP";
  } catch {
    return false;
  }
}
