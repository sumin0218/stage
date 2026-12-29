import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/validation.js';
import { VisitReferralService } from './visit-referral.service.js';

const uuid = new ZodPipe(z.uuid());
const visitReferralRequest = z.object({ artistId: z.uuid() });

// UC-22: the audience API of stats. No session, like every /public route.
@Controller('public/shows/:showId/visit-referrals')
export class StatsPublicController {
  constructor(@Inject(VisitReferralService) private readonly referrals: VisitReferralService) {}

  @Post()
  @HttpCode(204)
  async recordVisitReferral(
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(visitReferralRequest)) body: z.output<typeof visitReferralRequest>,
  ) {
    await this.referrals.record(showId, body.artistId);
  }
}
