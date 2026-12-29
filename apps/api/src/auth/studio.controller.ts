import { Body, Controller, Delete, HttpCode, Inject, Param, Post, Put, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AllowAnonymous, CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { emailField as email, ZodPipe } from '../common/validation.js';
import { uploadedImage } from '../storage/image-body.js';
import { ImageStorage } from '../storage/image-storage.js';
import type { AccountSummary } from './account.repository.js';
import { AccountService } from './account.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { SessionService, type OpenedSession } from './session.service.js';

const emailVerificationRequest = z.object({ email });
const emailVerificationConfirmRequest = z.object({ verificationCode: z.string().regex(/^[0-9]{6}$/) });
const accountCreateRequest = z.object({
  // A malformed token is 401 like an unknown one, not 400.
  verificationToken: z.string(),
  name: z.string().trim().min(1).max(50),
  password: z.string().min(8).max(128),
});
const loginRequest = z.object({ email, password: z.string().max(128) });

// Account verification, sign-up, login and logout (UC-01), the school email check (UC-30) and the
// account photo (UC-31). GET /studio/me is in show, which can
// name the clubs and shows (docs/architecture/contexts.md, 유스케이스 배정).
@Controller('studio')
export class AuthStudioController {
  constructor(
    @Inject(EmailVerificationService) private readonly verifications: EmailVerificationService,
    @Inject(AccountService) private readonly accounts: AccountService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Post('email-verifications')
  @HttpCode(202)
  @AllowAnonymous()
  async requestAccountVerification(
    @Body(new ZodPipe(emailVerificationRequest)) body: z.output<typeof emailVerificationRequest>,
  ) {
    const started = await this.verifications.requestForAccount(body.email);
    return {
      verificationId: started.verificationId,
      expiresAt: started.expiresAt.toISOString(),
      resendAvailableAt: started.resendAvailableAt.toISOString(),
    };
  }

  @Post('email-verifications/:verificationId/confirm')
  @HttpCode(200)
  @AllowAnonymous()
  async confirmAccountVerification(
    @Param('verificationId', new ZodPipe(z.uuid())) verificationId: string,
    @Body(new ZodPipe(emailVerificationConfirmRequest)) body: z.output<typeof emailVerificationConfirmRequest>,
  ) {
    const confirmed = await this.verifications.confirm('ACCOUNT', verificationId, body.verificationCode);
    return { verificationToken: confirmed.verificationToken, expiresAt: confirmed.expiresAt.toISOString() };
  }

  // UC-30 step 2. Needs a session: the school email is proved for an application the account files.
  @Post('school-verifications')
  @HttpCode(202)
  async requestSchoolVerification(
    @Body(new ZodPipe(emailVerificationRequest)) body: z.output<typeof emailVerificationRequest>,
  ) {
    const started = await this.verifications.requestForSchool(body.email);
    return {
      verificationId: started.verificationId,
      expiresAt: started.expiresAt.toISOString(),
      resendAvailableAt: started.resendAvailableAt.toISOString(),
    };
  }

  @Post('school-verifications/:verificationId/confirm')
  @HttpCode(200)
  async confirmSchoolVerification(
    @Param('verificationId', new ZodPipe(z.uuid())) verificationId: string,
    @Body(new ZodPipe(emailVerificationConfirmRequest)) body: z.output<typeof emailVerificationConfirmRequest>,
  ) {
    const confirmed = await this.verifications.confirm('SCHOOL', verificationId, body.verificationCode);
    return { verificationToken: confirmed.verificationToken, expiresAt: confirmed.expiresAt.toISOString() };
  }

  @Post('accounts')
  @HttpCode(201)
  @AllowAnonymous()
  async createAccount(@Body(new ZodPipe(accountCreateRequest)) body: z.output<typeof accountCreateRequest>) {
    return this.sessionResponse(await this.accounts.create(body.verificationToken, body.name, body.password));
  }

  @Post('sessions')
  @HttpCode(201)
  @AllowAnonymous()
  async login(@Body(new ZodPipe(loginRequest)) body: z.output<typeof loginRequest>, @Req() request: FastifyRequest) {
    return this.sessionResponse(await this.sessions.login(body.email, body.password, request.ip));
  }

  @Delete('sessions/current')
  @HttpCode(204)
  async logout(@CurrentAccount() account: SignedInAccount) {
    await this.sessions.logout(account);
  }

  // The body is the image file itself (docs/architecture/api.md, 이미지).
  @Put('me/photo')
  async putMyPhoto(@CurrentAccount() account: SignedInAccount, @Body() body: unknown) {
    return this.accountResponse(account, await this.accounts.setPhoto(account.accountId, uploadedImage(body)));
  }

  @Delete('me/photo')
  async deleteMyPhoto(@CurrentAccount() account: SignedInAccount) {
    await this.accounts.removePhoto(account.accountId);
    return this.accountResponse(account, null);
  }

  private async sessionResponse(session: OpenedSession) {
    return {
      sessionToken: session.sessionToken,
      expiresAt: session.expiresAt.toISOString(),
      account: await this.accountResponse(session.account, session.photoKey),
    };
  }

  // Account, field by field.
  private async accountResponse({ accountId, email, name }: AccountSummary, photoKey: string | null) {
    return { accountId, email, name, photoUrl: await this.storage.urlOf(photoKey) };
  }
}
