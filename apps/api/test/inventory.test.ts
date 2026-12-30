import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inventoryRefusal, remaining, ticketTypes, type TicketTypeName, type Usage } from '../src/ticketing/domain/inventory.js';

const plan = (capacity: number, allocations: [number, number, number, number], quotaTotal = 0) => ({
  capacity,
  allocations: new Map(ticketTypes.map((type, index) => [type, allocations[index]])),
  quotaTotal,
});
const none = new Map<TicketTypeName, Usage>();

test('잔량: allocation less valid tickets and holds, never below zero', () => {
  assert.equal(remaining(10, { validCount: 3, held: 2 }), 5);
  assert.equal(remaining(5, { validCount: 3, held: 2 }), 0);
  assert.equal(remaining(3, { validCount: 3, held: 2 }), 0);
});

test('R22: the allocations together fit in the capacity', () => {
  assert.equal(inventoryRefusal(plan(100, [60, 20, 10, 10]), none), undefined);
  assert.deepEqual(inventoryRefusal(plan(100, [60, 20, 10, 11]), none), { code: 'CAPACITY_EXCEEDED' });
  assert.equal(inventoryRefusal(plan(0, [0, 0, 0, 0]), none), undefined);
});

test('R24: the quotas together fit in the performer invite allocation', () => {
  assert.equal(inventoryRefusal(plan(100, [60, 20, 10, 10], 20), none), undefined);
  assert.deepEqual(inventoryRefusal(plan(100, [60, 20, 10, 10], 21), none), { code: 'INVITE_QUOTA_OVER_ALLOCATION' });
});

test('R23: an allocation never goes below what its type has issued and holds, checked in type order', () => {
  const usage = new Map<TicketTypeName, Usage>([
    ['GENERAL', { validCount: 30, held: 0 }],
    ['GUEST_INVITE', { validCount: 2, held: 3 }],
  ]);
  assert.equal(inventoryRefusal(plan(100, [30, 20, 5, 10]), usage), undefined);
  assert.deepEqual(inventoryRefusal(plan(100, [29, 20, 4, 10]), usage), {
    code: 'ALLOCATION_BELOW_USAGE',
    ticketType: 'GENERAL',
    minimum: 30,
  });
  assert.deepEqual(inventoryRefusal(plan(100, [30, 20, 4, 10]), usage), {
    code: 'ALLOCATION_BELOW_USAGE',
    ticketType: 'GUEST_INVITE',
    minimum: 5,
  });
  // The totals are judged first.
  assert.deepEqual(inventoryRefusal(plan(10, [29, 20, 4, 10]), usage), { code: 'CAPACITY_EXCEEDED' });
});
