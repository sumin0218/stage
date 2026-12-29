import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ClubModule } from '../club/club.module.js';
import { CueSheetRepository } from './cue-sheet.repository.js';
import { CueSheetService } from './cue-sheet.service.js';
import { MeService } from './me.service.js';
import { ShowPublicController } from './public.controller.js';
import { ShowPageService } from './show-page.service.js';
import { ShowFacade } from './show.facade.js';
import { ShowRepository } from './show.repository.js';
import { ShowService } from './show.service.js';
import { CueSheetStudioController, ShowStudioController } from './studio.controller.js';

@Module({
  imports: [AuthModule, ClubModule],
  controllers: [ShowPublicController, ShowStudioController, CueSheetStudioController],
  providers: [ShowRepository, CueSheetRepository, MeService, ShowService, ShowPageService, CueSheetService, ShowFacade],
  exports: [ShowFacade],
})
export class ShowModule {}
