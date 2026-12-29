import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ShowFacade } from '../show/show.facade.js';
import { visitReferral, VisitThrottle } from './domain/visit-throttle.js';
import { VisitReferralRepository } from './visit-referral.repository.js';

// UC-22 step 3: a visit that came in by a performer link. The audience web sends it once, when the
// page opens; with no email, IP, device or time stored (R37), the same visitor twice is two visits.
@Injectable()
export class VisitReferralService implements OnModuleInit, OnModuleDestroy {
  private sweeping?: NodeJS.Timeout;

  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowFacade) private readonly shows: ShowFacade,
    @Inject(VisitReferralRepository) private readonly referrals: VisitReferralRepository,
    @Inject(VisitThrottle) private readonly throttle: VisitThrottle,
  ) {}

  // Client addresses leave memory soon after their minute even when no one sends another visit.
  // unref() so the timer alone never keeps the process running.
  onModuleInit() {
    this.sweeping = setInterval(() => this.throttle.sweep(), visitReferral.sweepMs);
    this.sweeping.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweeping);
  }

  // A show audiences can open (404 otherwise, a draft included) and an artist on one of its segments
  // (422). An artist taken off the show at the same time may still be counted once: the count is a
  // guide, not a record anything else depends on. Past the limit for this client and show it is 429,
  // before the database is asked anything; the address stays in memory only.
  async record(showId: string, artistId: string, client: string): Promise<void> {
    const wait = this.throttle.take(client, showId);
    if (wait > 0) throw new AppError('RATE_LIMITED', {}, { retryAfter: wait });
    await this.transactions.run(async () => {
      const found = await this.shows.audiencePerformer(showId, artistId);
      if (found === 'NO_SHOW') throw new AppError('NOT_FOUND');
      if (found === 'NOT_PERFORMER') throw new AppError('REFERENCE_NOT_FOUND', { field: 'artistId' });
      await this.referrals.insert(showId, artistId);
    });
  }
}
