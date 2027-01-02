import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { SchoolModule } from '../school/school.module.js';
import { ClubAdminController } from './admin.controller.js';
import { ArtistRepository } from './artist.repository.js';
import { ArtistService } from './artist.service.js';
import { ClubApplicationRepository } from './club-application.repository.js';
import { ClubApplicationService } from './club-application.service.js';
import { ClubFacade } from './club.facade.js';
import { ClubRepository } from './club.repository.js';
import { ClubService } from './club.service.js';
import { SchoolAdminController } from './school-admin.controller.js';
import { StageAdminGuard } from './stage-admin.guard.js';
import {
  ArtistStudioController,
  ClubApplicationStudioController,
  ClubJoinStudioController,
  ClubStudioController,
  MyArtistStudioController,
  MyClubStudioController,
} from './studio.controller.js';

// club calls notification for the application decision mail (UC-30, ADR 0008) and school for the
// campus an application chooses and the STAGE admin school routes (D56, ADR 0016).
@Module({
  imports: [AuthModule, NotificationModule, SchoolModule],
  controllers: [
    ClubStudioController,
    ArtistStudioController,
    MyArtistStudioController,
    MyClubStudioController,
    ClubApplicationStudioController,
    ClubJoinStudioController,
    ClubAdminController,
    SchoolAdminController,
  ],
  providers: [
    ClubRepository,
    ArtistRepository,
    ClubApplicationRepository,
    ClubService,
    ArtistService,
    ClubApplicationService,
    ClubFacade,
    StageAdminGuard,
  ],
  exports: [ClubFacade],
})
export class ClubModule {}
