import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ShowFacade } from '../show/show.facade.js';
import { VisitReferralRepository } from './visit-referral.repository.js';

// UC-22 step 3: a visit that came in by a performer link. The audience web sends it once, when the
// page opens; with no email, IP, device or time kept (R37), the same visitor twice is two visits.
@Injectable()
export class VisitReferralService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowFacade) private readonly shows: ShowFacade,
    @Inject(VisitReferralRepository) private readonly referrals: VisitReferralRepository,
  ) {}

  // A show audiences can open (404 otherwise, a draft included) and an artist on one of its segments
  // (422). An artist taken off the show at the same time may still be counted once: the count is a
  // guide, not a record anything else depends on.
  record(showId: string, artistId: string): Promise<void> {
    return this.transactions.run(async () => {
      const found = await this.shows.audiencePerformer(showId, artistId);
      if (found === 'NO_SHOW') throw new AppError('NOT_FOUND');
      if (found === 'NOT_PERFORMER') throw new AppError('REFERENCE_NOT_FOUND', { field: 'artistId' });
      await this.referrals.insert(showId, artistId);
    });
  }
}
