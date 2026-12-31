import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { ZodPipe } from '../common/validation.js';
import type { Participant, ParticipantRoleName } from './domain/show-roles.js';
import { ShowParticipantService } from './show-participant.service.js';

const uuid = new ZodPipe(z.uuid());
// The lead is changed with PUT …/lead, never given or taken back here (R3).
const participantRole = new ZodPipe(z.enum(['STAFF', 'ARTIST']));
const showLeadRequest = z.object({ accountId: z.uuid() });

// UC-05. Roles: OFFICER for the list and for staff and artist roles, PRESIDENT for the lead
// (openapi.yaml x-stage-roles). The session guard has already checked the session; the service
// checks the role in the database.
@Controller('studio/shows/:showId')
export class ShowParticipantController {
  constructor(@Inject(ShowParticipantService) private readonly participants: ShowParticipantService) {}

  @Get('participants')
  async listShowParticipants(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return (await this.participants.list(showId, account.accountId)).map(participantResponse);
  }

  @Put('lead')
  async changeShowLead(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(showLeadRequest)) body: z.output<typeof showLeadRequest>,
  ) {
    return (await this.participants.changeLead(showId, account.accountId, body.accountId)).map(participantResponse);
  }

  @Put('participants/:accountId/roles/:role')
  @HttpCode(204)
  async grantShowRole(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Param('accountId', uuid) accountId: string,
    @Param('role', participantRole) role: ParticipantRoleName,
  ): Promise<void> {
    await this.participants.grant(showId, account.accountId, accountId, role);
  }

  @Delete('participants/:accountId/roles/:role')
  @HttpCode(204)
  async removeShowRole(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Param('accountId', uuid) accountId: string,
    @Param('role', participantRole) role: ParticipantRoleName,
  ): Promise<void> {
    await this.participants.remove(showId, account.accountId, accountId, role);
  }
}

// ShowParticipant, field by field.
function participantResponse({ accountId, email, name, clubRole, roles }: Participant) {
  return { accountId, email, name, clubRole, roles };
}
