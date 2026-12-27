import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { isOfficer, type ClubMember } from '../auth/auth.facade.js';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { emailField, slugField, ZodPipe } from '../common/validation.js';
import type { ClubRow } from './club.repository.js';
import { ClubService } from './club.service.js';

const clubCreateRequest = z.object({
  slug: slugField,
  name: z.string().trim().min(1).max(50),
  // Optional; an empty description is stored as none.
  description: z.string().max(1000).trim().optional().transform((value) => value || null),
});
// A new member always starts as a member; the president makes officers (UC-02).
const memberAddRequest = z.object({ email: emailField });
const memberRoleRequest = z.object({ role: z.enum(['OFFICER', 'MEMBER']) });
const uuid = new ZodPipe(z.uuid());

// Clubs and members (UC-02). Roles: ACCOUNT for making a club, CLUB_MEMBER for reading it, OFFICER
// for adding and expelling members, PRESIDENT for officer changes and the hand-over (openapi.yaml
// x-stage-roles). The session guard has already checked the session; the service checks the role in
// the database.
@Controller('studio/clubs')
export class ClubStudioController {
  constructor(@Inject(ClubService) private readonly clubs: ClubService) {}

  @Post()
  @HttpCode(201)
  async createClub(
    @CurrentAccount() account: SignedInAccount,
    @Body(new ZodPipe(clubCreateRequest)) body: z.output<typeof clubCreateRequest>,
  ) {
    return clubResponse(await this.clubs.create(account.accountId, body));
  }

  @Get(':clubId')
  async getClub(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    return clubResponse(await this.clubs.get(clubId, account.accountId));
  }

  @Get(':clubId/members')
  async listMembers(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    const { viewerRole, members } = await this.clubs.members(clubId, account.accountId);
    // Emails are for officers only (ADR 0007); members see names and roles.
    const withEmail = isOfficer(viewerRole);
    return members.map((member) => memberResponse(member, withEmail));
  }

  @Post(':clubId/members')
  @HttpCode(201)
  async addMember(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Body(new ZodPipe(memberAddRequest)) body: z.output<typeof memberAddRequest>,
  ) {
    return memberResponse(await this.clubs.addMember(clubId, account.accountId, body.email));
  }

  @Patch(':clubId/members/:accountId')
  async setMemberRole(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('accountId', uuid) accountId: string,
    @Body(new ZodPipe(memberRoleRequest)) body: z.output<typeof memberRoleRequest>,
  ) {
    return memberResponse(await this.clubs.setMemberRole(clubId, account.accountId, accountId, body.role));
  }

  @Post(':clubId/members/:accountId/hand-over')
  @HttpCode(200)
  async handOverPresident(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('accountId', uuid) accountId: string,
  ) {
    return memberResponse(await this.clubs.handOver(clubId, account.accountId, accountId));
  }

  @Delete(':clubId/members/:accountId')
  @HttpCode(204)
  async expelMember(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('accountId', uuid) accountId: string,
  ) {
    await this.clubs.expelMember(clubId, account.accountId, accountId);
  }
}

function clubResponse(club: ClubRow) {
  return { ...club, createdAt: club.createdAt.toISOString() };
}

// The add, role and hand-over routes answer an officer or the president, so they carry the email.
function memberResponse(member: ClubMember, withEmail = true) {
  const { accountId, email, name, role, createdAt } = member;
  return { accountId, ...(withEmail ? { email } : {}), name, role, createdAt: createdAt.toISOString() };
}
