import { Body, Controller, Get, Inject, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentAccount, type SignedInAccount } from '../../common/current-account.js';
import { ZodPipe } from '../../common/validation.js';
import { ticketTypes } from '../domain/inventory.js';
import type { InventorySave } from '../inventory.repository.js';
import { InventoryService, type InventoryView } from './inventory.service.js';

const uuid = new ZodPipe(z.uuid());
// A show of a few hundred seats needs far less; the bound keeps sums inside the integer columns.
const count = z.int().min(0).max(100_000);
// With an offset, so the moment does not depend on the API's time zone.
const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

// Each item of a list once, by the key given: the error points at the repeated item.
const once = <T>(key: (item: T) => string, message: string) => (items: T[], context: z.RefinementCtx) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(key(item))) context.addIssue({ code: 'custom', path: [index], message });
    seen.add(key(item));
  });
};

// UC-08: the whole inventory at once. The four ticket types come once each; a performer left out of
// inviteQuotas gets no quota.
const inventorySaveRequest = z
  .object({
    capacity: count,
    bookingOpensAt: instant.nullable(),
    allocations: z
      .array(z.object({ ticketType: z.enum(ticketTypes), allocation: count }))
      .length(ticketTypes.length)
      .superRefine(once((item) => item.ticketType, '티켓 유형마다 한 번씩 보내야 합니다.')),
    inviteQuotas: z
      .array(z.object({ artistId: z.uuid(), quota: count }))
      .max(200)
      .superRefine(once((item) => item.artistId, '같은 출연자가 두 번 있습니다.')),
  })
  .transform(
    (body): InventorySave => ({
      capacity: body.capacity,
      bookingOpensAt: body.bookingOpensAt,
      allocations: new Map(body.allocations.map(({ ticketType, allocation }) => [ticketType, allocation])),
      quotas: new Map(body.inviteQuotas.map(({ artistId, quota }) => [artistId, quota])),
    }),
  );

// UC-08 티켓 배정 설정. Role: OFFICER (openapi.yaml x-stage-roles).
@Controller('studio/shows/:showId/inventory')
export class InventoryStudioController {
  constructor(@Inject(InventoryService) private readonly inventory: InventoryService) {}

  @Get()
  async getInventory(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return inventoryResponse(await this.inventory.get(showId, account.accountId));
  }

  @Put()
  async saveInventory(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(inventorySaveRequest)) body: InventorySave,
  ) {
    return inventoryResponse(await this.inventory.save(showId, account.accountId, body));
  }
}

function inventoryResponse(view: InventoryView) {
  return {
    showId: view.showId,
    capacity: view.capacity,
    bookingOpensAt: view.bookingOpensAt,
    allocations: view.allocations.map(({ ticketType, allocation, validCount, held, remaining }) => ({
      ticketType,
      allocation,
      validCount,
      held,
      remaining,
    })),
    inviteQuotas: view.inviteQuotas.map(({ artistId, name, quota, validCount, held, remaining }) => ({
      artistId,
      name,
      quota,
      validCount,
      held,
      remaining,
    })),
    updatedAt: view.updatedAt,
  };
}
