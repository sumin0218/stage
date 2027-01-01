import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BookingReadinessPort } from './booking-readiness.port.js';
import { ClubModule } from '../club/club.module.js';
import { MeService } from './me.service.js';
import { ShowPublicController } from './public.controller.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowArtistService } from './show-artist.service.js';
import { ShowPageService } from './show-page.service.js';
import { ShowFacade } from './show.facade.js';
import { ShowRepository } from './show.repository.js';
import { ShowService } from './show.service.js';
import { ShowArtistStudioController, ShowStudioController } from './studio.controller.js';

@Module({
  imports: [AuthModule, ClubModule],
  controllers: [ShowPublicController, ShowStudioController, ShowArtistStudioController],
  providers: [
    BookingReadinessPort,
    ShowRepository,
    ShowArtistRepository,
    ShowAccessService,
    MeService,
    ShowService,
    ShowPageService,
    ShowArtistService,
    ShowFacade,
  ],
  exports: [ShowFacade],
})
export class ShowModule {}
