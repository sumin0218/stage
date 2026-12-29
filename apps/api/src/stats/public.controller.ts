import { Body, Controller, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ZodPipe } from '../common/validation.js';
import { VisitReferralService } from './visit-referral.service.js';

const uuid = new ZodPipe(z.uuid());
const visitReferralRequest = z.object({ artistId: z.uuid() });

// UC-22: the audience API of stats. No session, like every /public route. The client address is the
// one the audience web passes on in X-Forwarded-For, believed only from TRUST_PROXY.
@Controller('public/shows/:showId/visit-referrals')
export class StatsPublicController {
  constructor(@Inject(VisitReferralService) private readonly referrals: VisitReferralService) {}

  @Post()
  @HttpCode(204)
  async recordVisitReferral(
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(visitReferralRequest)) body: z.output<typeof visitReferralRequest>,
    @Req() request: FastifyRequest,
  ) {
    await this.referrals.record(showId, body.artistId, request.ip);
  }
}
