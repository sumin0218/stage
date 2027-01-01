import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BookingReadinessPort } from './booking-readiness.port.js';
import { ClubModule } from '../club/club.module.js';
import { CueSheetRepository } from './cue-sheet.repository.js';
import { CueSheetService } from './cue-sheet.service.js';
import { MeService } from './me.service.js';
import { ShowPublicController } from './public.controller.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowArtistRepository } from './show-artist.repository.js';
import { ShowArtistService } from './show-artist.service.js';
import { ShowPageService } from './show-page.service.js';
import { ShowFacade } from './show.facade.js';
import { ShowRepository } from './show.repository.js';
import { ShowService } from './show.service.js';
import { CueSheetStudioController, ShowArtistStudioController, ShowStudioController } from './studio.controller.js';

@Module({
  imports: [AuthModule, ClubModule],
  controllers: [ShowPublicController, ShowStudioController, ShowArtistStudioController, CueSheetStudioController],
  providers: [
    BookingReadinessPort,
    ShowRepository,
    ShowArtistRepository,
    CueSheetRepository,
    ShowAccessService,
    MeService,
    ShowService,
    ShowPageService,
    ShowArtistService,
    CueSheetService,
    ShowFacade,
  ],
  exports: [ShowFacade],
})
export class ShowModule {}
