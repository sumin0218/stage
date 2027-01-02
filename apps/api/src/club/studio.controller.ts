import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { artistAccountResponse, isOfficer, schoolAffiliationResponse, type ClubMember, type JoinLink } from '../auth/auth.facade.js';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { emailField, slugField, ZodPipe } from '../common/validation.js';
import { uploadedImage } from '../storage/image-body.js';
import { ImageStorage } from '../storage/image-storage.js';
import { ArtistService, type MyArtist, type StudioArtist } from './artist.service.js';
import { ClubApplicationService, type ClubApplicationView } from './club-application.service.js';
import type { ClubRow } from './club.repository.js';
import { ClubService } from './club.service.js';
import { campusResponse } from '../school/school.facade.js';
import { guestTypes, instagramHandleOf, instagramHandlePattern } from './domain/artist.js';
import { clubGenres, isInstagramProfile } from './domain/club-application.js';

// Checked as text first so the stored link starts with https:// exactly (club_applications_homepage_url_check,
// club_applications_instagram_url_check, club_applications_president_post_link_check).
const httpsLink = z.string().regex(/^https:\/\//).pipe(z.url({ protocol: /^https$/ }));
const applicationName = z.string().trim().min(1).max(50);
// D34. Only an application takes a genre; an approved club keeps it (정할 것 26).
const clubGenre = z.enum(clubGenres);
// An empty description is stored as none.
const applicationDescription = z.string().max(1000).trim().transform((value) => value || null);
// R59: the school of an artist from another school. An application chooses a campus instead (D56).
const schoolName = z.string().trim().min(1).max(50);
// D51: both addresses are required. The Instagram one is the club's profile page.
const homepageUrl = z.string().trim().max(500).pipe(httpsLink);
const instagramUrl = z
  .string()
  .trim()
  .max(500)
  .pipe(httpsLink)
  .refine(isInstagramProfile, { message: 'https://instagram.com/계정 형식의 인스타그램 계정 주소를 적어 주세요.' });
// Optional (#145): an empty link is stored as none.
const presidentPostLink = z.string().trim().max(500).transform((value) => value || null).pipe(httpsLink.nullable());
const applicationNote = z.string().trim().min(1).max(1000);
// A malformed token is VERIFICATION_EXPIRED like an ended one, not 400.
const schoolVerificationToken = z.string();
const clubApplicationRequest = z.object({
  slug: slugField,
  name: applicationName,
  genre: clubGenre,
  description: applicationDescription.optional().transform((value) => value ?? null),
  campusId: z.uuid(),
  homepageUrl,
  instagramUrl,
  presidentPostLink: presidentPostLink.optional().transform((value) => value ?? null),
  note: applicationNote,
  schoolVerificationToken,
});
// Filing a rejected application again (R54). Only the fields sent change; null clears the optional
// ones. The token is sent only when the school email changes (정할 것 10).
const clubReapplyRequest = z.object({
  slug: slugField.optional(),
  name: applicationName.optional(),
  genre: clubGenre.optional(),
  description: applicationDescription.nullable().optional(),
  campusId: z.uuid().optional(),
  homepageUrl: homepageUrl.optional(),
  instagramUrl: instagramUrl.optional(),
  presidentPostLink: presidentPostLink.nullable().optional(),
  note: applicationNote.optional(),
  schoolVerificationToken: schoolVerificationToken.optional(),
});
// A new member always starts as a member; the president makes officers (UC-02).
const memberAddRequest = z.object({ email: emailField });
const memberRoleRequest = z.object({ role: z.enum(['OFFICER', 'MEMBER']) });
// D28: the club home's member list asks for a page, a part of the name and a role. All are optional;
// an empty or blank name is no filter.
const memberListQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  query: z
    .string()
    .max(50)
    .trim()
    .optional()
    .transform((value) => value || undefined),
  role: z.enum(['PRESIDENT', 'OFFICER', 'MEMBER']).optional(),
});
// 32 random bytes in base64url (openapi.yaml SecretToken). The token never goes into an error.
const joinTokenRequest = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const artistName = z.string().trim().min(1).max(50);
// An empty bio is stored as none, like an empty club description.
const artistBio = z.string().max(1000).trim().transform((value) => value || null);
// The short line beside the name in a lineup, such as 보컬 (decision 19). Empty is stored as none.
const artistTagline = z.string().max(30).trim().transform((value) => value || null);
// Decision 20: one leading @ may come along; empty is none (instagramHandleOf).
const instagramHandle = z
  .string()
  .max(31)
  .transform(instagramHandleOf)
  .refine((handle) => handle === null || instagramHandlePattern.test(handle), {
    message: '인스타그램 아이디는 영문, 숫자, 마침표, 밑줄로 30자까지 적어 주세요.',
  });
const artistCreateRequest = z.object({
  slug: slugField,
  name: artistName,
  tagline: artistTagline.optional(),
  accountId: z.uuid().optional(),
  guestType: z.enum(guestTypes).optional(),
  schoolName: schoolName.optional(),
  bio: artistBio.optional(),
  profilePublicConsent: z.boolean().optional(),
  instagramHandle: instagramHandle.nullable().optional(),
  instagramPublicConsent: z.boolean().optional(),
});
// Only the fields sent change (openapi.yaml ArtistUpdateRequest, minProperties 1). accountId null
// takes the link off.
const artistUpdateRequest = z
  .object({
    slug: slugField.optional(),
    name: artistName.optional(),
    tagline: artistTagline.nullable().optional(),
    accountId: z.uuid().nullable().optional(),
    guestType: z.enum(guestTypes).optional(),
    schoolName: schoolName.nullable().optional(),
    bio: artistBio.nullable().optional(),
    profilePublicConsent: z.boolean().optional(),
    instagramHandle: instagramHandle.nullable().optional(),
    instagramPublicConsent: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), { message: '바꿀 필드를 하나 이상 보내 주세요.' });
// UC-31: the linked account's own fields only (openapi.yaml MyArtistUpdateRequest). The name, slug,
// tagline and link stay with officers, so any other key is 400 (R45).
const myArtistUpdateRequest = z
  .strictObject({
    bio: artistBio.nullable().optional(),
    profilePublicConsent: z.boolean().optional(),
    instagramHandle: instagramHandle.nullable().optional(),
    instagramPublicConsent: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), { message: '바꿀 필드를 하나 이상 보내 주세요.' });
const uuid = new ZodPipe(z.uuid());

// UC-30 for the applicant: file an application and follow it. Any signed-in account (ACCOUNT).
// Clubs are no longer made here; an approved application makes them (D13).
@Controller('studio/club-applications')
export class ClubApplicationStudioController {
  constructor(@Inject(ClubApplicationService) private readonly applications: ClubApplicationService) {}

  @Post()
  @HttpCode(201)
  async createClubApplication(
    @CurrentAccount() account: SignedInAccount,
    @Body(new ZodPipe(clubApplicationRequest)) body: z.output<typeof clubApplicationRequest>,
  ) {
    return myApplicationResponse(await this.applications.apply(account.accountId, body));
  }

  @Get()
  async listMyClubApplications(@CurrentAccount() account: SignedInAccount) {
    return (await this.applications.mine(account.accountId)).map(myApplicationResponse);
  }

  @Post(':applicationId/reapply')
  @HttpCode(201)
  async reapplyClubApplication(
    @CurrentAccount() account: SignedInAccount,
    @Param('applicationId', uuid) applicationId: string,
    @Body(new ZodPipe(clubReapplyRequest)) body: z.output<typeof clubReapplyRequest>,
  ) {
    return myApplicationResponse(await this.applications.reapply(account.accountId, applicationId, body));
  }
}

// Clubs and members (UC-02). Roles: CLUB_MEMBER for reading a club, OFFICER for adding and expelling
// members, PRESIDENT for officer changes and the hand-over (openapi.yaml x-stage-roles). The session
// guard has already checked the session; the service checks the role in the database.
@Controller('studio/clubs')
export class ClubStudioController {
  constructor(
    @Inject(ClubService) private readonly clubs: ClubService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Get(':clubId')
  async getClub(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    return clubResponse(await this.clubs.get(clubId, account.accountId));
  }

  @Get(':clubId/members')
  async listMembers(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Query(new ZodPipe(memberListQuery)) query: z.output<typeof memberListQuery>,
  ) {
    const { viewerRole, list } = await this.clubs.members(clubId, account.accountId, query);
    // Emails are for officers only (ADR 0007); members see names, photos, schools and roles.
    const withEmail = isOfficer(viewerRole);
    const { total, memberCount, page, pageSize } = list;
    const items = await Promise.all(list.items.map((member) => memberResponse(this.storage, member, withEmail)));
    return { items, total, memberCount, page, pageSize };
  }

  @Post(':clubId/members')
  @HttpCode(201)
  async addMember(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Body(new ZodPipe(memberAddRequest)) body: z.output<typeof memberAddRequest>,
  ) {
    return memberResponse(this.storage, await this.clubs.addMember(clubId, account.accountId, body.email));
  }

  @Patch(':clubId/members/:accountId')
  async setMemberRole(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('accountId', uuid) accountId: string,
    @Body(new ZodPipe(memberRoleRequest)) body: z.output<typeof memberRoleRequest>,
  ) {
    return memberResponse(this.storage, await this.clubs.setMemberRole(clubId, account.accountId, accountId, body.role));
  }

  @Post(':clubId/members/:accountId/hand-over')
  @HttpCode(200)
  async handOverPresident(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('accountId', uuid) accountId: string,
  ) {
    return memberResponse(this.storage, await this.clubs.handOver(clubId, account.accountId, accountId));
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

  // UC-29: one live join link per club, so the path is singular like /poster (R40).
  @Get(':clubId/join-link')
  async getJoinLink(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    return joinLinkResponse(await this.clubs.liveJoinLink(clubId, account.accountId));
  }

  // The only response that carries the token; the database keeps its hash.
  @Post(':clubId/join-link')
  @HttpCode(201)
  async createJoinLink(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    const link = await this.clubs.createJoinLink(clubId, account.accountId);
    return { ...joinLinkResponse(link), token: link.token };
  }

  @Delete(':clubId/join-link')
  @HttpCode(204)
  async disableJoinLink(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    await this.clubs.disableJoinLink(clubId, account.accountId);
  }
}

// UC-03. Roles: CLUB_MEMBER reads, OFFICER adds, edits and deletes (openapi.yaml x-stage-roles). The
// service checks the role in the database.
@Controller('studio/clubs/:clubId/artists')
export class ArtistStudioController {
  constructor(
    @Inject(ArtistService) private readonly artists: ArtistService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Get()
  async listArtists(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    const artists = await this.artists.list(clubId, account.accountId);
    return Promise.all(artists.map((artist) => artistResponse(this.storage, artist)));
  }

  @Post()
  @HttpCode(201)
  async createArtist(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Body(new ZodPipe(artistCreateRequest)) body: z.output<typeof artistCreateRequest>,
  ) {
    return artistResponse(this.storage, await this.artists.create(clubId, account.accountId, body));
  }

  @Patch(':artistId')
  async updateArtist(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('artistId', uuid) artistId: string,
    @Body(new ZodPipe(artistUpdateRequest)) body: z.output<typeof artistUpdateRequest>,
  ) {
    return artistResponse(this.storage, await this.artists.update(clubId, account.accountId, artistId, body));
  }

  // The body is the image file itself (docs/architecture/api.md, 이미지).
  @Put(':artistId/photo')
  async putArtistPhoto(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('artistId', uuid) artistId: string,
    @Body() body: unknown,
  ) {
    const artist = await this.artists.setPhoto(clubId, account.accountId, artistId, uploadedImage(body));
    return artistResponse(this.storage, artist);
  }

  @Delete(':artistId/photo')
  async deleteArtistPhoto(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('artistId', uuid) artistId: string,
  ) {
    return artistResponse(this.storage, await this.artists.removePhoto(clubId, account.accountId, artistId));
  }

  @Delete(':artistId')
  @HttpCode(204)
  async deleteArtist(
    @CurrentAccount() account: SignedInAccount,
    @Param('clubId', uuid) clubId: string,
    @Param('artistId', uuid) artistId: string,
  ) {
    await this.artists.remove(clubId, account.accountId, artistId);
  }
}

// D43 for any signed-in account (ACCOUNT): leave one of its clubs. Not a member is 404.
@Controller('studio/me/clubs')
export class MyClubStudioController {
  constructor(@Inject(ClubService) private readonly clubs: ClubService) {}

  @Delete(':clubId')
  @HttpCode(204)
  async leaveClub(@CurrentAccount() account: SignedInAccount, @Param('clubId', uuid) clubId: string) {
    await this.clubs.leave(clubId, account.accountId);
  }
}

// UC-31 for any signed-in account (ACCOUNT): the profiles linked to it, in any of its clubs, with the
// fields it sets on them and their photos (R45). A profile not linked to it is 404.
@Controller('studio/me/artists')
export class MyArtistStudioController {
  constructor(
    @Inject(ArtistService) private readonly artists: ArtistService,
    @Inject(ImageStorage) private readonly storage: ImageStorage,
  ) {}

  @Get()
  async listMyArtists(@CurrentAccount() account: SignedInAccount) {
    const mine = await this.artists.listMine(account.accountId);
    return Promise.all(mine.map((artist) => myArtistResponse(this.storage, artist)));
  }

  @Patch(':artistId')
  async updateMyArtist(
    @CurrentAccount() account: SignedInAccount,
    @Param('artistId', uuid) artistId: string,
    @Body(new ZodPipe(myArtistUpdateRequest)) body: z.output<typeof myArtistUpdateRequest>,
  ) {
    return myArtistResponse(this.storage, await this.artists.updateMine(account.accountId, artistId, body));
  }

  @Put(':artistId/photo')
  async putMyArtistPhoto(
    @CurrentAccount() account: SignedInAccount,
    @Param('artistId', uuid) artistId: string,
    @Body() body: unknown,
  ) {
    return artistResponse(this.storage, await this.artists.setOwnPhoto(account.accountId, artistId, uploadedImage(body)));
  }

  @Delete(':artistId/photo')
  async deleteMyArtistPhoto(@CurrentAccount() account: SignedInAccount, @Param('artistId', uuid) artistId: string) {
    return artistResponse(this.storage, await this.artists.removeOwnPhoto(account.accountId, artistId));
  }
}

// UC-29 for any signed-in account (ACCOUNT): see what a join link opens, then join. The token comes in
// the body so it stays out of access logs (docs/architecture/api.md, 경로 규칙).
@Controller('studio/join-links')
export class ClubJoinStudioController {
  constructor(@Inject(ClubService) private readonly clubs: ClubService) {}

  @Post('lookup')
  @HttpCode(200)
  async lookupJoinLink(
    @CurrentAccount() account: SignedInAccount,
    @Body(new ZodPipe(joinTokenRequest)) body: z.output<typeof joinTokenRequest>,
  ) {
    const { club, role } = await this.clubs.previewJoinLink(body.token, account.accountId);
    return { club: clubResponse(club), role: role ?? null };
  }

  // 201 when the account became a member here, 200 when it already was one.
  @Post('join')
  async joinClub(
    @CurrentAccount() account: SignedInAccount,
    @Body(new ZodPipe(joinTokenRequest)) body: z.output<typeof joinTokenRequest>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { club, role, joined } = await this.clubs.joinWithLink(body.token, account.accountId);
    void reply.status(joined ? 201 : 200);
    return { club: clubResponse(club), role };
  }
}

// The applicant's own view and the base of the admin view. The school email and the note appear
// only here and in the admin API (ADR 0008).
export function myApplicationResponse(application: ClubApplicationView) {
  const { applicationId, slug, name, genre, description, schoolName, schoolEmail, homepageUrl, instagramUrl, presidentPostLink, note, status } =
    application;
  return {
    applicationId,
    slug,
    name,
    genre,
    description,
    campus: application.campus && campusResponse(application.campus),
    schoolName,
    schoolEmail,
    homepageUrl,
    instagramUrl,
    presidentPostLink,
    note,
    previousApplicationId: application.previousApplicationId,
    status,
    rejectReason: application.rejectReason,
    clubId: application.clubId,
    createdAt: application.createdAt.toISOString(),
    decidedAt: application.decidedAt?.toISOString() ?? null,
  };
}

// Club members see the photo whatever the consent, which decides only what audiences see (R45).
async function artistResponse(storage: ImageStorage, artist: StudioArtist) {
  const { artistId, slug, name, tagline, account, guestType, schoolName, bio } = artist;
  const { profilePublicConsent, instagramHandle, instagramPublicConsent } = artist;
  return {
    artistId,
    slug,
    name,
    tagline,
    account: account && artistAccountResponse(account),
    guestType,
    schoolName,
    photoUrl: await storage.urlOf(artist.photoKey),
    bio,
    profilePublicConsent,
    instagramHandle,
    instagramPublicConsent,
    createdAt: artist.createdAt.toISOString(),
    updatedAt: artist.updatedAt.toISOString(),
  };
}

// MyArtist: the studio artist and its club.
async function myArtistResponse(storage: ImageStorage, artist: MyArtist) {
  const { clubId, slug, name } = artist.club;
  return { ...(await artistResponse(storage, artist)), club: { clubId, slug, name } };
}

// Club in openapi.yaml. The campus link stays out until the club screens show the school (#133).
function clubResponse(club: ClubRow) {
  const { clubId, slug, name, genre, description, homepageUrl, instagramUrl, createdAt } = club;
  return { clubId, slug, name, genre, description, homepageUrl, instagramUrl, createdAt: createdAt.toISOString() };
}

function joinLinkResponse(link: JoinLink) {
  return { joinLinkId: link.joinLinkId, createdAt: link.createdAt.toISOString(), createdBy: link.createdBy };
}

// ClubMember, field by field: the phone and the birth date stay out (R51). The add, role and hand-over
// routes answer an officer or the president, so they carry the email.
async function memberResponse(storage: ImageStorage, member: ClubMember, withEmail = true) {
  const { accountId, email, name, school, role, createdAt } = member;
  return {
    accountId,
    ...(withEmail ? { email } : {}),
    name,
    photoUrl: await storage.urlOf(member.photoKey),
    school: schoolAffiliationResponse(school),
    role,
    createdAt: createdAt.toISOString(),
  };
}
