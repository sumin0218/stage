import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ShowFacade, type BookingReadiness, type BookingReadinessReader } from '../../show/show.facade.js';
import { InventoryRepository } from '../inventory.repository.js';

// How publishing reads the booking of a show with free tickets: the capacity and the booking opening of
// its inventory root (R58). show defines the port and ticketing fills it when the app starts, so the
// code still depends only downward (docs/adr/0015-publish-readiness-port.md). Reads in the caller's
// transaction without a lock; the caller holds the show row.
@Injectable()
export class InventoryBookingReadiness implements BookingReadinessReader, OnModuleInit {
  constructor(
    @Inject(ShowFacade) private readonly shows: ShowFacade,
    @Inject(InventoryRepository) private readonly inventory: InventoryRepository,
  ) {}

  onModuleInit(): void {
    this.shows.provideBookingReadiness(this);
  }

  async bookingReadiness(showId: string): Promise<BookingReadiness | undefined> {
    const root = await this.inventory.find(showId);
    return root && { capacity: root.capacity, bookingOpensAt: root.bookingOpensAt };
  }
}
