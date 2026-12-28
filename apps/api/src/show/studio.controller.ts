import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { slugField, ZodPipe } from '../common/validation.js';
import { MeService } from './me.service.js';
import type { ShowRow } from './show.repository.js';
import { ShowService } from './show.service.js';

const ticketingMode = z.enum(['FREE_GENERAL_ADMISSION', 'NONE']);
const showName = z.string().trim().min(1).max(100);
const venueName = z.string().trim().min(1).max(100);
// With an offset, so the moment does not depend on the API's time zone.
const startsAt = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
// Free text that may be cleared: null or an empty string is stored as none.
const clearable = (max: number) =>
  z.string().max(max).trim().nullable().transform((value) => value || null);

const showCreateRequest = z.object({
  slug: slugField,
  name: showName,
  ticketingMode,
  startsAt: startsAt.optional().transform((value) => value ?? null),
  venueName: venueName.optional().transform((value) => value ?? null),
  leadAccountId: z.uuid().optional().transform((value) => value ?? null),
});
const showUpdateRequest = z
  .object({
    name: showName.optional(),
    ticketingMode: ticketingMode.optional(),
    startsAt: startsAt.nullable().optional(),
    venueName: venueName.nullable().optional(),
    venueGuide: clearable(2000).optional(),
    theme: z.enum(['UNDERGROUND']).optional(),
    accentColor: z.string().regex(/^#[0-9A-F]{6}$/).nullable().optional(),
    description: clearable(5000).optional(),
    notice: clearable(2000).optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), '바꿀 값을 하나 이상 보내 주세요.');
const uuid = new ZodPipe(z.uuid());

// GET /studio/me (UC-01) and shows (UC-04). Roles: PRESIDENT for making a show, SHOW_PARTICIPANT or
// OFFICER for reading it, LEAD or OFFICER for changing it (openapi.yaml x-stage-roles). The session guard has already
// checked the session; the service checks the role in the database.
@Controller('studio')
export class ShowStudioController {
  constructor(
    @Inject(MeService) private readonly me: MeService,
    @Inject(ShowService) private readonly shows: ShowService,
  ) {}

  @Get('me')
  async getMe(@CurrentAccount() account: SignedInAccount) {
    const me = await this.me.of(account);
    return {
      ...me,
      shows: me.shows.map((show) => ({ ...show, startsAt: show.startsAt?.toISOString() ?? null })),
    };
  }

  @Post('clubs/:clubId/shows')
  @HttpCode(201)
  async createShow(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Body(new ZodPipe(showCreateRequest)) body: z.output<typeof showCreateRequest>,
  ) {
    const { leadAccountId, ...values } = body;
    return showResponse(await this.shows.create(clubId, account.accountId, values, leadAccountId));
  }

  @Get('shows/:showId')
  async getShow(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return showResponse(await this.shows.get(showId, account.accountId));
  }

  @Patch('shows/:showId')
  async updateShow(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(showUpdateRequest)) body: z.output<typeof showUpdateRequest>,
  ) {
    return showResponse(await this.shows.update(showId, account.accountId, body));
  }
}

// StudioShow, field by field. The poster address is built from poster_key once posters are uploaded
// (#29); until then no show has one.
function showResponse(show: ShowRow) {
  return {
    showId: show.showId,
    clubId: show.clubId,
    slug: show.slug,
    name: show.name,
    status: show.status,
    ticketingMode: show.ticketingMode,
    startsAt: iso(show.startsAt),
    venueName: show.venueName,
    venueGuide: show.venueGuide,
    posterUrl: null,
    theme: show.theme,
    accentColor: show.accentColor,
    description: show.description,
    notice: show.notice,
    publishedAt: iso(show.publishedAt),
    endedAt: iso(show.endedAt),
    createdAt: show.createdAt.toISOString(),
    updatedAt: show.updatedAt.toISOString(),
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
