import { Module } from '@nestjs/common';
import { ShowModule } from '../show/show.module.js';
import { VisitThrottle } from './domain/visit-throttle.js';
import { StatsPublicController } from './public.controller.js';
import { VisitReferralRepository } from './visit-referral.repository.js';
import { VisitReferralService } from './visit-referral.service.js';

// stats reads the other contexts and nothing calls it (docs/architecture/contexts.md, 의존 방향). For
// now it only records visits that came by a performer link; the counts come with UC-12.
@Module({
  imports: [ShowModule],
  controllers: [StatsPublicController],
  providers: [
    VisitReferralRepository,
    VisitReferralService,
    { provide: VisitThrottle, useFactory: () => new VisitThrottle() },
  ],
})
export class StatsModule {}
