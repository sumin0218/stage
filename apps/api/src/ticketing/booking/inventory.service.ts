import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade } from '../../auth/auth.facade.js';
import { AppError } from '../../common/app-error.js';
import { TransactionService } from '../../database/transaction.service.js';
import { missingBooking, ShowFacade, type NamedArtist, type TicketingShow } from '../../show/show.facade.js';
import { inventoryRefusal, remaining, type TicketTypeName, type Usage } from '../domain/inventory.js';
import {
  InventoryRepository,
  type AllocationRow,
  type InventoryRoot,
  type InventorySave,
  type QuotaRow,
} from '../inventory.repository.js';

export interface AllocationStatus extends AllocationRow {
  remaining: number;
}

export interface InviteQuotaStatus extends Usage {
  artistId: string;
  name: string;
  quota: number;
  remaining: number;
}

export interface InventoryView extends InventoryRoot {
  allocations: AllocationStatus[];
  inviteQuotas: InviteQuotaStatus[];
}

// UC-08: the capacity, the allocation of each ticket type, the performers' invite quotas and the
// booking opening of a show with free general admission. Officers of the club that runs the show set
// them; the first save makes the inventory.
//
// Checks run in this order: the show exists (404), the account's role (403), the show has tickets
// (409 TICKETING_DISABLED), then for a save the show has not ended by the request's clock (409,
// decision 16), a published show keeps its capacity and booking opening (422, R58), the quota artists
// (422), and R22, R24, R23 under the locks.
@Injectable()
export class InventoryService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowFacade) private readonly shows: ShowFacade,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(InventoryRepository) private readonly inventory: InventoryRepository,
  ) {}

  // OFFICER. 404 until the first save.
  get(showId: string, actorId: string): Promise<InventoryView> {
    return this.transactions.run(async () => {
      const show = await this.ticketed(showId, actorId);
      const root = await this.inventory.find(showId);
      if (!root) throw new AppError('NOT_FOUND');
      return this.view(show, root, await this.inventory.allocations(showId, false), await this.inventory.quotas(showId));
    });
  }

  // OFFICER. The show row is share-locked first, so a publish of the show waits for this save and this
  // save sees a publish that finished first (R58). The root lock puts saves of one show in a row (R22).
  // The type row locks make bookings, link making and reclaims of the show wait, and this save waits for
  // theirs, so the valid counts and holds it compares stay true until it commits (R23, R24).
  save(showId: string, actorId: string, request: InventorySave): Promise<InventoryView> {
    return this.transactions.run(async () => {
      const show = await this.ticketed(showId, actorId, true);
      if (show.phase === 'ENDED') throw new AppError('INVALID_SHOW_STATUS', { showStatus: show.status, showPhase: show.phase });
      if (show.status !== 'DRAFT') {
        const missingFields = missingBooking(show.ticketingMode, request);
        if (missingFields.length > 0) throw new AppError('PUBLISH_REQUIREMENTS_MISSING', { missingFields });
      }
      await this.inventory.create(showId, request.capacity);
      await this.inventory.lockRoot(showId);
      const allocations = await this.inventory.allocations(showId, true);
      const kept = await this.inventory.quotas(showId);

      // R50: a new quota goes to an artist of the lineup. A quota kept for an artist taken off the lineup
      // may be sent back, since its invites still count.
      const { lineup } = await this.shows.performers(show);
      const allowed = new Set([...lineup.map(({ artistId }) => artistId), ...kept.map(({ artistId }) => artistId)]);
      const stranger = [...request.quotas.keys()].find((artistId) => !allowed.has(artistId));
      if (stranger) throw new AppError('REFERENCE_NOT_FOUND', { field: 'artistId', artistId: stranger });

      const quotaTotal = [...request.quotas.values()].reduce((sum, quota) => sum + quota, 0);
      const usage = new Map<TicketTypeName, Usage>(allocations.map(({ ticketType, validCount, held }) => [ticketType, { validCount, held }]));
      const refusal = inventoryRefusal({ capacity: request.capacity, allocations: request.allocations, quotaTotal }, usage);
      if (refusal) {
        const { code, ...fields } = refusal;
        throw new AppError(code, fields);
      }

      await this.inventory.save(showId, request, kept);
      const root = await this.inventory.find(showId);
      if (!root) throw new Error('a saved inventory was not found');
      return this.view(show, root, await this.inventory.allocations(showId, false), await this.inventory.quotas(showId));
    });
  }

  private async ticketed(showId: string, actorId: string, share = false): Promise<TicketingShow> {
    const show = await this.shows.ticketingShow(showId, new Date(), share);
    if (!show) throw new AppError('NOT_FOUND');
    await this.auth.requireShowAccess(show, actorId, ['OFFICER']);
    if (show.ticketingMode !== 'FREE_GENERAL_ADMISSION') throw new AppError('TICKETING_DISABLED');
    return show;
  }

  // The lineup by name, each performer with its quota or none yet, then by name the artists taken off the
  // lineup that still have a quota row (decision 28; ShowFacade.performers orders both). A save deletes
  // such a row once it is left out and no invite link points at it.
  private async view(
    show: TicketingShow,
    root: InventoryRoot,
    allocations: AllocationRow[],
    quotas: QuotaRow[],
  ): Promise<InventoryView> {
    const rows = new Map(quotas.map((row) => [row.artistId, row]));
    const { lineup, others } = await this.shows.performers(show, [...rows.keys()]);
    const status = ({ artistId, name }: NamedArtist): InviteQuotaStatus => {
      const row = rows.get(artistId);
      const quota = row?.quota ?? 0;
      const usage = { validCount: row?.validCount ?? 0, held: row?.held ?? 0 };
      return { artistId, name, quota, ...usage, remaining: remaining(quota, usage) };
    };
    return {
      ...root,
      allocations: allocations.map((row) => ({ ...row, remaining: remaining(row.allocation, row) })),
      inviteQuotas: [...lineup.map(status), ...others.map(status)],
    };
  }
}
