import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, gt, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { ticketTypes, type TicketTypeName, type Usage } from './domain/inventory.js';
import { inventories, inviteLinks, inviteQuotas, ticketAllocations, tickets } from './ticketing.schema.js';

export interface InventoryRoot {
  showId: string;
  capacity: number;
  bookingOpensAt: Date | null;
  updatedAt: Date;
}

export interface AllocationRow extends Usage {
  ticketType: TicketTypeName;
  allocation: number;
}

export interface QuotaRow extends Usage {
  artistId: string;
  quota: number;
  // Whether an invite link points at the quota row, which then cannot be deleted.
  linked: boolean;
}

export interface InventorySave {
  capacity: number;
  bookingOpensAt: Date | null;
  allocations: ReadonlyMap<TicketTypeName, number>;
  quotas: ReadonlyMap<string, number>;
}

const rootColumns = {
  showId: inventories.showId,
  capacity: inventories.capacity,
  bookingOpensAt: inventories.bookingOpensAt,
  updatedAt: inventories.updatedAt,
};

// A link holds a ticket while it is unused and unexpired (docs/domain/aggregates.md, 잔량). Expiry is
// judged by the database clock of the statement, so a save that waited for a lock counts at the time
// it got it.
const holding = sql`${inviteLinks.status} = 'ACTIVE' AND ${inviteLinks.expiresAt} > statement_timestamp()`;

// The inventory root, its four type rows and the invite quotas (UC-08). Saves run under lockRoot and
// lockAllocations, so a save waits for any booking, link or reclaim that holds a type row, and they
// wait for it (docs/domain/aggregates.md, 초대 링크 사용, 만료, 회수).
@Injectable()
export class InventoryRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  private get db() {
    return this.transactions.executor();
  }

  async find(showId: string): Promise<InventoryRoot | undefined> {
    const [row] = await this.db.select(rootColumns).from(inventories).where(eq(inventories.showId, showId));
    return row;
  }

  // The first save makes the root and the four type rows at zero. A save running at the same time
  // waits on the root's primary key, then finds the row the other one made.
  async create(showId: string, capacity: number): Promise<void> {
    await this.db.insert(inventories).values({ showId, capacity }).onConflictDoNothing({ target: inventories.showId });
    await this.db
      .insert(ticketAllocations)
      .values(ticketTypes.map((ticketType) => ({ showId, ticketType })))
      .onConflictDoNothing({ target: [ticketAllocations.showId, ticketAllocations.ticketType] });
  }

  // R22: one save of a show's inventory at a time. FOR NO KEY UPDATE leaves the foreign keys that
  // point at the root free.
  async lockRoot(showId: string): Promise<InventoryRoot | undefined> {
    const [row] = await this.db.select(rootColumns).from(inventories).where(eq(inventories.showId, showId)).for('no key update');
    return row;
  }

  // The type rows with their valid counts and holds. With lock, the rows stay locked until the
  // transaction ends and the holds are counted after the lock (R23, R24).
  async allocations(showId: string, lock: boolean): Promise<AllocationRow[]> {
    const query = this.db
      .select({
        ticketType: ticketAllocations.ticketType,
        allocation: ticketAllocations.allocation,
        validCount: ticketAllocations.validCount,
      })
      .from(ticketAllocations)
      .where(eq(ticketAllocations.showId, showId))
      .orderBy(asc(ticketAllocations.ticketType));
    const rows = lock ? await query.for('no key update') : await query;
    const held = new Map(
      (
        await this.db
          .select({ ticketType: inviteLinks.ticketType, held: count() })
          .from(inviteLinks)
          .where(and(eq(inviteLinks.showId, showId), holding))
          .groupBy(inviteLinks.ticketType)
      ).map((row) => [row.ticketType, row.held]),
    );
    return rows.map((row) => ({ ...row, held: held.get(row.ticketType) ?? 0 }));
  }

  // Each performer's quota with its valid invites and holds. Read after allocations(showId, true),
  // which locks the performer invite type row that link making locks too.
  async quotas(showId: string): Promise<QuotaRow[]> {
    const rows = await this.db
      .select({ artistId: inviteQuotas.artistId, quota: inviteQuotas.quota })
      .from(inviteQuotas)
      .where(eq(inviteQuotas.showId, showId));
    if (rows.length === 0) return [];
    const valid = await this.db
      .select({ artistId: inviteLinks.artistId, n: count() })
      .from(tickets)
      .innerJoin(inviteLinks, eq(inviteLinks.id, tickets.inviteLinkId))
      .where(and(eq(tickets.showId, showId), ne(tickets.status, 'CANCELED'), isNotNull(inviteLinks.artistId)))
      .groupBy(inviteLinks.artistId);
    const links = await this.db
      .select({
        artistId: inviteLinks.artistId,
        n: count(),
        held: sql<number>`count(*) FILTER (WHERE ${holding})`.mapWith(Number),
      })
      .from(inviteLinks)
      .where(and(eq(inviteLinks.showId, showId), isNotNull(inviteLinks.artistId)))
      .groupBy(inviteLinks.artistId);
    const validOf = new Map(valid.map((row) => [row.artistId, row.n]));
    const linksOf = new Map(links.map((row) => [row.artistId, row]));
    return rows.map(({ artistId, quota }) => ({
      artistId,
      quota,
      validCount: validOf.get(artistId) ?? 0,
      held: linksOf.get(artistId)?.held ?? 0,
      linked: (linksOf.get(artistId)?.n ?? 0) > 0,
    }));
  }

  // Call after lockRoot and allocations(showId, true). Quotas left out of the save become zero; a row
  // no invite link points at is deleted instead, so the list keeps only performers that matter.
  async save(showId: string, values: InventorySave, kept: readonly QuotaRow[]): Promise<void> {
    await this.db
      .update(inventories)
      .set({ capacity: values.capacity, bookingOpensAt: values.bookingOpensAt, updatedAt: sql`now()` })
      .where(eq(inventories.showId, showId));
    for (const ticketType of ticketTypes) {
      await this.db
        .update(ticketAllocations)
        .set({ allocation: values.allocations.get(ticketType) ?? 0 })
        .where(and(eq(ticketAllocations.showId, showId), eq(ticketAllocations.ticketType, ticketType)));
    }
    if (values.quotas.size > 0) {
      await this.db
        .insert(inviteQuotas)
        .values([...values.quotas].map(([artistId, quota]) => ({ showId, artistId, quota })))
        .onConflictDoUpdate({
          target: [inviteQuotas.showId, inviteQuotas.artistId],
          set: { quota: sql`excluded.quota` },
        });
    }
    const left = kept.filter(({ artistId }) => !values.quotas.has(artistId));
    const unlinked = left.filter((row) => !row.linked).map((row) => row.artistId);
    const linked = left.filter((row) => row.linked).map((row) => row.artistId);
    if (unlinked.length > 0) {
      await this.db.delete(inviteQuotas).where(and(eq(inviteQuotas.showId, showId), inArray(inviteQuotas.artistId, unlinked)));
    }
    if (linked.length > 0) {
      await this.db
        .update(inviteQuotas)
        .set({ quota: 0 })
        .where(and(eq(inviteQuotas.showId, showId), inArray(inviteQuotas.artistId, linked), gt(inviteQuotas.quota, 0)));
    }
  }
}
