// The inventory of a show with free general admission (UC-08, R22–R24). No Nest, Drizzle or pg here.
//
// The remaining quantity of a ticket type is its allocation less the valid tickets and what unused,
// unexpired invite links hold (docs/domain/aggregates.md, 잔량). General and walk-in tickets have no
// links, so nothing is held for them.

export const ticketTypes = ['GENERAL', 'PERFORMER_INVITE', 'GUEST_INVITE', 'WALK_IN'] as const;
export type TicketTypeName = (typeof ticketTypes)[number];

export interface Usage {
  validCount: number;
  held: number;
}

// Never below zero: a quota lowered under what a performer already uses reads as nothing left, and
// links are only made within the remaining quantity of their type (R23), so nothing is overbooked.
export function remaining(allocation: number, usage: Usage): number {
  return Math.max(0, allocation - usage.validCount - usage.held);
}

export interface InventoryPlan {
  capacity: number;
  allocations: ReadonlyMap<TicketTypeName, number>;
  // The quotas the save keeps, omitted performers at zero.
  quotaTotal: number;
}

export type InventoryRefusal =
  | { code: 'CAPACITY_EXCEEDED' }
  | { code: 'INVITE_QUOTA_OVER_ALLOCATION' }
  | { code: 'ALLOCATION_BELOW_USAGE'; ticketType: TicketTypeName; minimum: number };

// The first rule a save breaks, judged with the usage read under the type row locks. The totals come
// first, then each type in ticketTypes order, so the same plan always gets the same answer.
export function inventoryRefusal(
  plan: InventoryPlan,
  usage: ReadonlyMap<TicketTypeName, Usage>,
): InventoryRefusal | undefined {
  const allocationOf = (type: TicketTypeName) => plan.allocations.get(type) ?? 0;
  // R22: the allocations together fit in the capacity.
  const total = ticketTypes.reduce((sum, type) => sum + allocationOf(type), 0);
  if (total > plan.capacity) return { code: 'CAPACITY_EXCEEDED' };
  // R24: the quotas together fit in the performer invite allocation.
  if (plan.quotaTotal > allocationOf('PERFORMER_INVITE')) return { code: 'INVITE_QUOTA_OVER_ALLOCATION' };
  // R23: an allocation never goes below what its type has issued and holds.
  for (const type of ticketTypes) {
    const used = usage.get(type) ?? { validCount: 0, held: 0 };
    const minimum = used.validCount + used.held;
    if (allocationOf(type) < minimum) return { code: 'ALLOCATION_BELOW_USAGE', ticketType: type, minimum };
  }
  return undefined;
}
