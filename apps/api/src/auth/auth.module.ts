import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { readConfig } from '../config.js';
import { NotificationModule } from '../notification/notification.module.js';
import { SchoolModule } from '../school/school.module.js';
import { AccountRepository } from './account.repository.js';
import { AccountService } from './account.service.js';
import { AuthFacade } from './auth.facade.js';
import { ClubMembershipService } from './club-membership.service.js';
import { LoginThrottle } from './domain/login-throttle.js';
import { PhoneSendThrottle } from './domain/phone-send-throttle.js';
import { EmailVerificationService } from './email-verification.service.js';
import { JoinLinkRepository } from './join-link.repository.js';
import { JoinLinkService } from './join-link.service.js';
import { MembershipRepository } from './membership.repository.js';
import { PhoneVerificationRepository } from './phone-verification.repository.js';
import { PhoneVerificationService, SMS_LIMITS, type SmsLimits } from './phone-verification.service.js';
import { ProfileService } from './profile.service.js';
import { SchoolAffiliationService } from './school-affiliation.service.js';
import { SessionGuard } from './session.guard.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import { ShowParticipantController } from './show-participant.controller.js';
import { ShowParticipantService } from './show-participant.service.js';
import { StageAdminRepository } from './stage-admin.repository.js';
import { AuthStudioController } from './studio.controller.js';
import { VerificationRepository } from './verification.repository.js';

@Module({
  imports: [NotificationModule, SchoolModule],
  controllers: [AuthStudioController, ShowParticipantController],
  providers: [
    AccountRepository,
    SessionRepository,
    VerificationRepository,
    PhoneVerificationRepository,
    MembershipRepository,
    StageAdminRepository,
    JoinLinkRepository,
    EmailVerificationService,
    PhoneVerificationService,
    AccountService,
    SchoolAffiliationService,
    ProfileService,
    SessionService,
    ClubMembershipService,
    JoinLinkService,
    ShowParticipantService,
    AuthFacade,
    { provide: LoginThrottle, useFactory: () => new LoginThrottle() },
    { provide: PhoneSendThrottle, useFactory: () => new PhoneSendThrottle() },
    { provide: SMS_LIMITS, useFactory: (): SmsLimits => ({ daily: readConfig().SMS_DAILY_LIMIT }) },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [AuthFacade],
})
export class AuthModule {}
