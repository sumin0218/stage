import { callApi, type Inventory, type ShowArtist, type ShowParticipant } from "../../../lib/api";
import { leaveIfSignedOut } from "../../../lib/auth";
import { frameTime } from "../../../lib/datetime";
import type { ShowContext } from "./load";

// Each read gives undefined when the API refuses it (a role the account lacks) or fails, so the page
// draws what it has. "none" is a show whose ticket inventory is not set yet (404).
export async function readLineup(context: ShowContext): Promise<ShowArtist[] | undefined> {
  const result = await callApi<ShowArtist[]>("GET", `/studio/shows/${encodeURIComponent(context.show.showId)}/artists`, { token: context.token });
  leaveIfSignedOut(result);
  return result.ok ? result.data : undefined;
}

export async function readParticipants(context: ShowContext): Promise<ShowParticipant[] | undefined> {
  if (!context.officer) return undefined;
  const result = await callApi<ShowParticipant[]>("GET", `/studio/shows/${encodeURIComponent(context.show.showId)}/participants`, { token: context.token });
  leaveIfSignedOut(result);
  return result.ok ? result.data : undefined;
}

export async function readInventory(context: ShowContext): Promise<Inventory | "none" | undefined> {
  if (!context.officer || !context.free) return undefined;
  const result = await callApi<Inventory>("GET", `/studio/shows/${encodeURIComponent(context.show.showId)}/inventory`, { token: context.token });
  leaveIfSignedOut(result);
  if (result.ok) return result.data;
  return result.problem.code === "NOT_FOUND" ? "none" : undefined;
}

export const allocationOf = (inventory: Inventory, type: Inventory["allocations"][number]["ticketType"]) =>
  inventory.allocations.find((row) => row.ticketType === type);

// 무료 자유석 · 정원 180명 · 3월 2일 (화) 20:00 오픈
export function bookingSummary(inventory: Inventory): string {
  return ["무료 자유석", `정원 ${inventory.capacity}명`, inventory.bookingOpensAt && `${frameTime(inventory.bookingOpensAt)} 오픈`]
    .filter(Boolean).join(" · ");
}

// Staff for the day: every officer (D48) and the members added to this show.
export function staffCounts(participants: ShowParticipant[]) {
  const staff = participants.filter((participant) => participant.roles.includes("STAFF"));
  const officers = staff.filter((participant) => participant.clubRole !== "MEMBER").length;
  return { officers, added: staff.length - officers, total: staff.length };
}
