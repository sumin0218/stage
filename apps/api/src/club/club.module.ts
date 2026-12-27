import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { ClubAdminController } from './admin.controller.js';
import { ClubApplicationRepository } from './club-application.repository.js';
import { ClubApplicationService } from './club-application.service.js';
import { ClubFacade } from './club.facade.js';
import { ClubRepository } from './club.repository.js';
import { ClubService } from './club.service.js';
import { StageAdminGuard } from './stage-admin.guard.js';
import { ClubApplicationStudioController, ClubJoinStudioController, ClubStudioController } from './studio.controller.js';

// club calls notification for the application decision mail (UC-30, ADR 0008).
@Module({
  imports: [AuthModule, NotificationModule],
  controllers: [ClubStudioController, ClubApplicationStudioController, ClubJoinStudioController, ClubAdminController],
  providers: [ClubRepository, ClubApplicationRepository, ClubService, ClubApplicationService, ClubFacade, StageAdminGuard],
  exports: [ClubFacade],
})
export class ClubModule {}
