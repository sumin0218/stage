import { Body, Controller, Delete, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AllowAnonymous, CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { ZodPipe } from '../common/validation.js';
import { AccountService } from './account.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { SessionService, type OpenedSession } from './session.service.js';

// Email (openapi.yaml): stored and compared lowercase (R1), with surrounding spaces dropped.
const email = z.string().trim().pipe(z.email().max(254)).transform((value) => value.toLowerCase());

const emailVerificationRequest = z.object({ email });
const emailVerificationConfirmRequest = z.object({ verificationCode: z.string().regex(/^[0-9]{6}$/) });
const accountCreateRequest = z.object({
  // A malformed token is 401 like an unknown one, not 400.
  verificationToken: z.string(),
  name: z.string().trim().min(1).max(50),
  password: z.string().min(8).max(128),
});
const loginRequest = z.object({ email, password: z.string().max(128) });

// Account verification, sign-up, login and logout (UC-01). GET /studio/me is in show, which can
// name the clubs and shows (docs/architecture/contexts.md, 유스케이스 배정).
@Controller('studio')
export class AuthStudioController {
  constructor(
    @Inject(EmailVerificationService) private readonly verifications: EmailVerificationService,
    @Inject(AccountService) private readonly accounts: AccountService,
    @Inject(SessionService) private readonly sessions: SessionService,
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

  @Post('accounts')
  @HttpCode(201)
  @AllowAnonymous()
  async createAccount(@Body(new ZodPipe(accountCreateRequest)) body: z.output<typeof accountCreateRequest>) {
    return sessionResponse(await this.accounts.create(body.verificationToken, body.name, body.password));
  }

  @Post('sessions')
  @HttpCode(201)
  @AllowAnonymous()
  async login(@Body(new ZodPipe(loginRequest)) body: z.output<typeof loginRequest>, @Req() request: FastifyRequest) {
    return sessionResponse(await this.sessions.login(body.email, body.password, request.ip));
  }

  @Delete('sessions/current')
  @HttpCode(204)
  async logout(@CurrentAccount() account: SignedInAccount) {
    await this.sessions.logout(account);
  }
}

function sessionResponse(session: OpenedSession) {
  return { sessionToken: session.sessionToken, expiresAt: session.expiresAt.toISOString(), account: session.account };
}
