import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AllowAnonymous, CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { emailField as email, ZodPipe } from '../common/validation.js';
import { departmentNameMax, normalizeDepartmentName } from '../school/school.facade.js';
import { uploadedImage } from '../storage/image-body.js';
import { ImageStorage } from '../storage/image-storage.js';
import type { AccountSummary } from './account.repository.js';
import { AccountService } from './account.service.js';
import { normalizePhone } from './domain/phone.js';
import { birthDateProblem, earliestAdmissionYear, latestAdmissionYear } from './domain/profile.js';
import { EmailVerificationService, type VerificationStarted } from './email-verification.service.js';
import { PhoneVerificationService } from './phone-verification.service.js';
import { ProfileService, type AccountProfile } from './profile.service.js';
import { SessionService, type OpenedSession } from './session.service.js';

const emailVerificationRequest = z.object({ email });
const emailVerificationConfirmRequest = z.object({ verificationCode: z.string().regex(/^[0-9]{6}$/) });

// PhoneNumber: digits, spaces and hyphens in, digits out (domain/phone.ts).
const phone = z
  .string()
  .max(20)
  .transform((value, context) => {
    const normalized = normalizePhone(value);
    if (normalized !== undefined) return normalized;
    context.addIssue({ code: 'custom', message: '휴대전화 번호를 010-1234-5678처럼 적어 주세요.' });
    return z.NEVER;
  });
// BirthDate: checked against today in Korea when the request arrives.
const birthDate = z.iso.date().superRefine((value, context) => {
  const problem = birthDateProblem(value, new Date());
  if (problem === 'range') context.addIssue({ code: 'custom', message: '1900-01-01부터 오늘까지의 날짜를 적어 주세요.' });
  if (problem === 'age') context.addIssue({ code: 'custom', message: '만 14세 이상만 가입할 수 있습니다.' });
});
// SchoolAffiliationRequest (R51). The department is matched by name after the same spacing rule the
// department list uses (R63).
const school = z.object({
  campusId: z.uuid(),
  department: z.string().max(200).transform(normalizeDepartmentName).pipe(z.string().min(1).max(departmentNameMax)),
  admissionYear: z
    .number()
    .int()
    .min(earliestAdmissionYear)
    .refine((year) => year <= latestAdmissionYear(new Date()), { message: '올해 다음 해까지의 학번을 골라 주세요.' }),
});
const name = z.string().trim().min(1).max(50);
// A malformed token is 401 like an unknown one, not 400.
const verificationToken = z.string().max(200);
const phoneVerificationToken = z.string().max(200);

const accountCreateRequest = z.object({
  verificationToken,
  name,
  password: z.string().min(8).max(128),
  birthDate,
  phoneVerificationToken: phoneVerificationToken.optional(),
  school: school.optional(),
});
const phoneVerificationRequest = z.object({ phone, verificationToken });
const myPhoneVerificationRequest = z.object({ phone });
const profileUpdateRequest = z
  .object({
    name: name.optional(),
    birthDate: birthDate.optional(),
    phoneVerificationToken: phoneVerificationToken.optional(),
    school: school.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), { message: '바꿀 항목을 하나 이상 보내 주세요.' });
const loginRequest = z.object({ email, password: z.string().max(128) });

// Account verification, phone verification, sign-up, login and logout (UC-01), the school email check
// (UC-30), and the account profile and photo (UC-31). GET /studio/me is in show, which can
// name the clubs and shows (docs/architecture/contexts.md, 유스케이스 배정).
@Controller('studio')
export class AuthStudioController {
  constructor(
    @Inject(EmailVerificationService) private readonly verifications: EmailVerificationService,
    @Inject(PhoneVerificationService) private readonly phones: PhoneVerificationService,
    @Inject(AccountService) private readonly accounts: AccountService,
    @Inject(ProfileService) private readonly profiles: ProfileService,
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

  // D49 during sign-up: the sign-up's email token stands in for a session (docs/adr/0018-phone-verification.md).
  @Post('phone-verifications')
  @HttpCode(202)
  @AllowAnonymous()
  async requestPhoneVerification(
    @Body(new ZodPipe(phoneVerificationRequest)) body: z.output<typeof phoneVerificationRequest>,
    @Req() request: FastifyRequest,
  ) {
    return startedResponse(await this.phones.requestForSignUp(body.phone, body.verificationToken, request.ip));
  }

  @Post('phone-verifications/:verificationId/confirm')
  @HttpCode(200)
  @AllowAnonymous()
  async confirmPhoneVerification(
    @Param('verificationId', new ZodPipe(z.uuid())) verificationId: string,
    @Body(new ZodPipe(emailVerificationConfirmRequest)) body: z.output<typeof emailVerificationConfirmRequest>,
  ) {
    const confirmed = await this.phones.confirm(verificationId, body.verificationCode);
    return { verificationToken: confirmed.verificationToken, expiresAt: confirmed.expiresAt.toISOString() };
  }

  @Post('me/phone-verifications')
  @HttpCode(202)
  async requestMyPhoneVerification(
    @CurrentAccount() account: SignedInAccount,
    @Body(new ZodPipe(myPhoneVerificationRequest)) body: z.output<typeof myPhoneVerificationRequest>,
    @Req() request: FastifyRequest,
  ) {
    return startedResponse(await this.phones.requestForAccount(account, body.phone, request.ip));
  }

  @Post('accounts')
  @HttpCode(201)
  @AllowAnonymous()
  async createAccount(@Body(new ZodPipe(accountCreateRequest)) body: z.output<typeof accountCreateRequest>) {
    return this.sessionResponse(await this.accounts.create(body));
  }

  @Get('me/profile')
  async getMyProfile(@CurrentAccount() account: SignedInAccount) {
    return this.profileResponse(await this.profiles.get(account.accountId));
  }

  @Patch('me/profile')
  async updateMyProfile(
    @CurrentAccount() account: SignedInAccount,
    @Body(new ZodPipe(profileUpdateRequest)) body: z.output<typeof profileUpdateRequest>,
  ) {
    return this.profileResponse(await this.profiles.update(account, body));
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

  // AccountProfile, field by field: nothing else the account row holds goes out.
  private async profileResponse(profile: AccountProfile) {
    const { accountId, email, name, photoKey, phone, birthDate, school, needsProfileSetup } = profile;
    return {
      accountId,
      email,
      name,
      photoUrl: await this.storage.urlOf(photoKey),
      phone,
      birthDate,
      school: school && {
        campusId: school.campusId,
        schoolName: school.schoolName,
        campusName: school.campusName,
        name: school.name,
        department: school.department,
        admissionYear: school.admissionYear,
      },
      needsProfileSetup,
    };
  }

  // Account, field by field.
  private async accountResponse({ accountId, email, name }: AccountSummary, photoKey: string | null) {
    return { accountId, email, name, photoUrl: await this.storage.urlOf(photoKey) };
  }
}

function startedResponse(started: VerificationStarted) {
  return {
    verificationId: started.verificationId,
    expiresAt: started.expiresAt.toISOString(),
    resendAvailableAt: started.resendAvailableAt.toISOString(),
  };
}
