import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { slugField, ZodPipe } from '../common/validation.js';
import { CueSheetService } from './cue-sheet.service.js';
import { MeService } from './me.service.js';
import { ShowPageService, type ShowPage } from './show-page.service.js';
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

// SegmentInput and CueSheetSaveRequest. A stage plan field left out is cleared, as the save sends the
// whole cue sheet.
const optionalText = (max: number) =>
  z.string().max(max).trim().nullable().optional().transform((value) => value || null);
const optionalInt = (min: number, max: number) =>
  z.int().min(min).max(max).nullable().optional().transform((value) => value ?? null);
const segmentInput = z.object({
  segmentId: z.uuid().optional(),
  title: z.string().trim().min(1).max(100),
  artistIds: z
    .array(z.uuid())
    .max(30)
    .refine((ids) => new Set(ids).size === ids.length, '같은 아티스트를 한 번만 넣어 주세요.'),
  expectedDuration: z.int().min(1).max(86400),
  changeoverDuration: z.int().min(0).max(86400),
  micCount: optionalInt(0, 100),
  soundFileName: optionalText(200),
  lightingRequest: optionalText(1000),
  changeoverNote: optionalText(1000),
  staffNote: optionalText(1000),
  rehearsalPosition: optionalInt(1, 200),
  performerReady: z.boolean(),
});
const cueSheetSaveRequest = z.object({
  cueSheetVersion: z.int().min(0),
  segments: z
    .array(segmentInput)
    .max(200)
    .superRefine((segments, context) => {
      const seen = new Set<string>();
      segments.forEach(({ segmentId }, index) => {
        if (segmentId === undefined) return;
        if (seen.has(segmentId)) {
          context.addIssue({ code: 'custom', path: [index, 'segmentId'], message: '같은 무대를 한 번만 보내 주세요.' });
        }
        seen.add(segmentId);
      });
    }),
});

// GET /studio/me (UC-01), shows (UC-04) and the show page (UC-07). Roles: PRESIDENT for making a show,
// SHOW_PARTICIPANT or OFFICER for reading it and its page, LEAD or OFFICER for changing and publishing
// it (openapi.yaml x-stage-roles). The session guard has already
// checked the session; the service checks the role in the database.
@Controller('studio')
export class ShowStudioController {
  constructor(
    @Inject(MeService) private readonly me: MeService,
    @Inject(ShowService) private readonly shows: ShowService,
    @Inject(ShowPageService) private readonly pages: ShowPageService,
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

  @Get('shows/:showId/preview')
  async previewShowPage(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return showPageResponse(await this.pages.preview(showId, account.accountId));
  }

  @Post('shows/:showId/publish')
  @HttpCode(200)
  async publishShow(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return showResponse(await this.shows.publish(showId, account.accountId));
  }
}

// UC-06. Roles: OFFICER or STAFF (openapi.yaml x-stage-roles); the service tells them apart.
@Controller('studio/shows/:showId/cue-sheet')
export class CueSheetStudioController {
  constructor(@Inject(CueSheetService) private readonly cueSheets: CueSheetService) {}

  @Get()
  getCueSheet(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return this.cueSheets.get(showId, account.accountId);
  }

  @Put()
  saveCueSheet(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(cueSheetSaveRequest)) body: z.output<typeof cueSheetSaveRequest>,
  ) {
    return this.cueSheets.save(showId, account.accountId, body);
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

// ShowPage, field by field, so that nothing staff-only reaches it by accident: no private memo, staff
// note, contact, length or actual time (docs/architecture/contexts.md, 관객 응답에서 빼는 필드). Poster
// and photo addresses come with uploads (#29).
function showPageResponse({ show, club, booking, setlist, performers }: ShowPage) {
  return {
    showId: show.showId,
    clubSlug: club.slug,
    clubName: club.name,
    slug: show.slug,
    name: show.name,
    status: show.status,
    startsAt: iso(show.startsAt),
    venueName: show.venueName,
    posterUrl: null,
    theme: show.theme,
    accentColor: show.accentColor,
    ticketingMode: show.ticketingMode,
    booking: booking && { status: booking.status, opensAt: iso(booking.opensAt) },
    venueGuide: show.venueGuide,
    description: show.description,
    notice: show.notice,
    performers: performers.map((artist) => ({
      artistId: artist.artistId,
      slug: artist.slug,
      name: artist.name,
      photoUrl: null,
      bio: artist.bio,
    })),
    setlist: setlist.map((segment) => ({
      segmentId: segment.segmentId,
      position: segment.position,
      title: segment.title,
      artists: segment.artists.map(({ artistId, slug, name }) => ({ artistId, slug, name })),
      status: segment.status,
      plannedStartAt: iso(segment.plannedStartAt),
    })),
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
