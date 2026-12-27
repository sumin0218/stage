import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { NotificationModule } from '../notification/notification.module.js';
import { AccountRepository } from './account.repository.js';
import { AccountService } from './account.service.js';
import { AuthFacade } from './auth.facade.js';
import { ClubMembershipService } from './club-membership.service.js';
import { LoginThrottle } from './domain/login-throttle.js';
import { EmailVerificationService } from './email-verification.service.js';
import { JoinLinkRepository } from './join-link.repository.js';
import { JoinLinkService } from './join-link.service.js';
import { MembershipRepository } from './membership.repository.js';
import { SessionGuard } from './session.guard.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import { StageAdminRepository } from './stage-admin.repository.js';
import { AuthStudioController } from './studio.controller.js';
import { VerificationRepository } from './verification.repository.js';

@Module({
  imports: [NotificationModule],
  controllers: [AuthStudioController],
  providers: [
    AccountRepository,
    SessionRepository,
    VerificationRepository,
    MembershipRepository,
    StageAdminRepository,
    JoinLinkRepository,
    EmailVerificationService,
    AccountService,
    SessionService,
    ClubMembershipService,
    JoinLinkService,
    AuthFacade,
    { provide: LoginThrottle, useFactory: () => new LoginThrottle() },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [AuthFacade],
})
export class AuthModule {}
