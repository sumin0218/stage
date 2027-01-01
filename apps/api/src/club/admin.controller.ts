import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { ZodPipe } from '../common/validation.js';
import { ClubApplicationService, type AdminClubApplication } from './club-application.service.js';
import { ClubService, type AdminClub } from './club.service.js';
import { StageAdminGuard } from './stage-admin.guard.js';
import { myApplicationResponse } from './studio.controller.js';

const listQuery = z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING') });
const rejectRequest = z.object({ reason: z.string().trim().min(1).max(500) });
const uuid = new ZodPipe(z.uuid());

// The admin API (UC-30). x-stage-roles is STAGE_ADMIN on every route; StageAdminGuard checks it
// before validation of the target and before any lookup.
@Controller('admin')
@UseGuards(StageAdminGuard)
export class ClubAdminController {
  constructor(
    @Inject(ClubApplicationService) private readonly applications: ClubApplicationService,
    @Inject(ClubService) private readonly clubs: ClubService,
  ) {}

  @Get('club-applications')
  async listClubApplications(@Query(new ZodPipe(listQuery)) query: z.output<typeof listQuery>) {
    return (await this.applications.list(query.status)).map(adminApplicationResponse);
  }

  @Get('club-applications/:applicationId')
  async getClubApplication(@Param('applicationId', uuid) applicationId: string) {
    return adminApplicationResponse(await this.applications.get(applicationId));
  }

  @Post('club-applications/:applicationId/approve')
  @HttpCode(200)
  async approveClubApplication(
    @CurrentAccount() account: SignedInAccount,
    @Param('applicationId', uuid) applicationId: string,
  ) {
    return adminApplicationResponse(await this.applications.approve(account.accountId, applicationId));
  }

  @Post('club-applications/:applicationId/reject')
  @HttpCode(200)
  async rejectClubApplication(
    @CurrentAccount() account: SignedInAccount,
    @Param('applicationId', uuid) applicationId: string,
    @Body(new ZodPipe(rejectRequest)) body: z.output<typeof rejectRequest>,
  ) {
    return adminApplicationResponse(await this.applications.reject(account.accountId, applicationId, body.reason));
  }

  @Get('clubs')
  async listAdminClubs() {
    return (await this.clubs.listForAdmin()).map(adminClubResponse);
  }
}

function adminApplicationResponse(application: AdminClubApplication) {
  return { ...myApplicationResponse(application), applicant: application.applicant, decidedBy: application.decidedBy };
}

function adminClubResponse(club: AdminClub) {
  const { clubId, slug, name, genre, createdAt, memberCount, president } = club;
  return { clubId, slug, name, genre, createdAt: createdAt.toISOString(), memberCount, president };
}
