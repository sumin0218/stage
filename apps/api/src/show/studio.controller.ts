import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { slugField, ZodPipe } from '../common/validation.js';
import { uploadedImage } from '../storage/image-body.js';
import { ImageStorage } from '../storage/image-storage.js';
import { CueSheetService } from './cue-sheet.service.js';
import type { Readiness } from './domain/publish.js';
import { scheduleIsValid, scheduleMessage, showPhase } from './domain/show-phase.js';
import { MeService } from './me.service.js';
import { showPageImages, showPageResponse } from './show-page.response.js';
import { ShowPageService } from './show-page.service.js';
import { ShowArtistService, type ShowArtist } from './show-artist.service.js';
import type { ShowRow } from './show.repository.js';
import { ShowService } from './show.service.js';

const ticketingMode = z.enum(['FREE_GENERAL_ADMISSION', 'NONE']);
const showName = z.string().trim().min(1).max(100);
const venueName = z.string().trim().min(1).max(100);
// With an offset, so the moment does not depend on the API's time zone. Seconds are kept as sent; the
// studio sends whole minutes in Korean time (+09:00).
const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
// Free text that may be cleared: null or an empty string is stored as none.
const clearable = (max: number) =>
  z.string().max(max).trim().nullable().transform((value) => value || null);
// The address or the building and floor (D29). Optional, also after publishing.
const venueLocation = clearable(100);

// R48 on a request that sends both halves of the schedule. A half left out is checked against the
// stored one by the update itself.
const endsAfterStart = (schedule: { startsAt?: Date | null; endsAt?: Date | null }, context: z.RefinementCtx) => {
  if (!scheduleIsValid(schedule.startsAt ?? null, schedule.endsAt ?? null)) {
    context.addIssue({ code: 'custom', path: ['endsAt'], message: scheduleMessage });
  }
};

const showCreateRequest = z
  .object({
    slug: slugField,
    name: showName,
    ticketingMode,
    startsAt: instant.optional().transform((value) => value ?? null),
    endsAt: instant.optional().transform((value) => value ?? null),
    venueName: venueName.optional().transform((value) => value ?? null),
    venueLocation: venueLocation.optional().transform((value) => value ?? null),
    leadAccountId: z.uuid().optional().transform((value) => value ?? null),
  })
  .superRefine(endsAfterStart);
const showUpdateRequest = z
  .object({
    name: showName.optional(),
    ticketingMode: ticketingMode.optional(),
    startsAt: instant.nullable().optional(),
    endsAt: instant.nullable().optional(),
    venueName: venueName.nullable().optional(),
    venueLocation: venueLocation.optional(),
    venueGuide: clearable(2000).optional(),
    theme: z.enum(['UNDERGROUND']).optional(),
    accentColor: z.string().regex(/^#[0-9A-F]{6}$/).nullable().optional(),
    description: clearable(5000).optional(),
    notice: clearable(2000).optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), '바꿀 값을 하나 이상 보내 주세요.')
  .superRefine(endsAfterStart);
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
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Get('me')
  async getMe(@CurrentAccount() account: SignedInAccount) {
    const { account: { photoKey, ...summary }, ...me } = await this.me.of(account);
    return {
      ...me,
      account: { ...summary, photoUrl: await this.storage.urlOf(photoKey) },
      shows: me.shows.map((show) => ({ ...show, startsAt: iso(show.startsAt), endsAt: iso(show.endsAt) })),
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
    return this.respond(await this.shows.create(clubId, account.accountId, values, leadAccountId));
  }

  @Get('shows/:showId')
  async getShow(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return this.respond(await this.shows.get(showId, account.accountId));
  }

  @Patch('shows/:showId')
  async updateShow(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body(new ZodPipe(showUpdateRequest)) body: z.output<typeof showUpdateRequest>,
  ) {
    return this.respond(await this.shows.update(showId, account.accountId, body));
  }

  // The body is the image file itself (docs/architecture/api.md, 이미지).
  @Put('shows/:showId/poster')
  async putShowPoster(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body() body: unknown,
  ) {
    return this.respond(await this.shows.setPoster(showId, account.accountId, uploadedImage(body)));
  }

  @Delete('shows/:showId/poster')
  async deleteShowPoster(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return this.respond(await this.shows.removePoster(showId, account.accountId));
  }

  // A show photo: the body is the image file itself, one photo a request (R60).
  @Post('shows/:showId/photos')
  @HttpCode(201)
  async addShowPhoto(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Body() body: unknown,
  ) {
    return this.respond(await this.shows.addPhoto(showId, account.accountId, uploadedImage(body)));
  }

  @Delete('shows/:showId/photos/:photoId')
  async deleteShowPhoto(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Param('photoId', uuid) photoId: string,
  ) {
    return this.respond(await this.shows.removePhoto(showId, account.accountId, photoId));
  }

  @Get('shows/:showId/preview')
  async previewShowPage(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    const page = await this.pages.preview(showId, account.accountId);
    return showPageResponse(page, await showPageImages(this.storage, page));
  }

  @Post('shows/:showId/publish')
  @HttpCode(200)
  async publishShow(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return this.respond(await this.shows.publish(showId, account.accountId));
  }

  private async respond(show: ShowRow) {
    const photos = await Promise.all(
      (await this.shows.photos(show.showId)).map(async ({ photoId, objectKey }) => ({
        photoId,
        url: await this.storage.urlOf(objectKey),
      })),
    );
    return showResponse(show, await this.storage.urlOf(show.posterKey), photos, await this.shows.readiness(show));
  }
}

// UC-05 step 2: the show's lineup. Roles: SHOW_PARTICIPANT or OFFICER for reading it, OFFICER for
// changing it (openapi.yaml x-stage-roles). Each change answers with the lineup as it now is, by name
// (decision 28).
@Controller('studio/shows/:showId/artists')
export class ShowArtistStudioController {
  constructor(
    @Inject(ShowArtistService) private readonly artists: ShowArtistService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Get()
  async listShowArtists(@CurrentAccount() account: SignedInAccount, @Param('showId', uuid) showId: string) {
    return this.respond(await this.artists.list(showId, account.accountId));
  }

  @Put(':artistId')
  async assignShowArtist(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Param('artistId', uuid) artistId: string,
  ) {
    return this.respond(await this.artists.assign(showId, account.accountId, artistId));
  }

  @Delete(':artistId')
  async removeShowArtist(
    @CurrentAccount() account: SignedInAccount,
    @Param('showId', uuid) showId: string,
    @Param('artistId', uuid) artistId: string,
  ) {
    return this.respond(await this.artists.remove(showId, account.accountId, artistId));
  }

  // ShowArtist, field by field. The photo is signed without the consent check: only the club's members
  // read the lineup in the studio.
  private respond(lineup: ShowArtist[]) {
    return Promise.all(
      lineup.map(async (artist) => ({
        artistId: artist.artistId,
        slug: artist.slug,
        name: artist.name,
        tagline: artist.tagline,
        photoUrl: await this.storage.urlOf(artist.photoKey),
        account: artist.account && { accountId: artist.account.accountId, name: artist.account.name },
      })),
    );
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

// StudioShow, field by field. posterUrl is the signed address of poster_key, and photos the show photos
// in order (R60). The phase is read with this server's clock as the response is made (R49), and the
// readiness from the show and its booking (D41).
function showResponse(
  show: ShowRow,
  posterUrl: string | null,
  photos: { photoId: string; url: string | null }[],
  readiness: Readiness,
) {
  return {
    showId: show.showId,
    clubId: show.clubId,
    slug: show.slug,
    name: show.name,
    status: show.status,
    ticketingMode: show.ticketingMode,
    startsAt: iso(show.startsAt),
    endsAt: iso(show.endsAt),
    phase: showPhase(show, new Date()),
    venueName: show.venueName,
    venueLocation: show.venueLocation,
    venueGuide: show.venueGuide,
    posterUrl,
    posterColor: show.posterColor,
    photos,
    theme: show.theme,
    accentColor: show.accentColor,
    description: show.description,
    notice: show.notice,
    publishedAt: iso(show.publishedAt),
    endedAt: iso(show.endedAt),
    createdAt: show.createdAt.toISOString(),
    updatedAt: show.updatedAt.toISOString(),
    readiness,
  };
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
