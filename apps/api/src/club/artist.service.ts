import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, isOfficer, type LinkedAccount } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { prepareImage } from '../storage/image.js';
import { ImageUploads } from '../storage/image-uploads.js';
import { ArtistRepository, type ArtistClub, type ArtistRow, type ArtistValues, type OwnerValues } from './artist.repository.js';
import { ClubRepository } from './club.repository.js';
import { compareArtists, type GuestRequest, guestFieldsAfter, type GuestType, ownerFieldsIn, ownerFieldsRefusal } from './domain/artist.js';

// R59 for a request: the values to store, or 400 VALIDATION_FAILED naming the fields.
function guestFields(before: ArtistRow | null, linkedAfter: string | null, request: GuestRequest) {
  const result = guestFieldsAfter(before, linkedAfter !== null, request);
  if ('errors' in result) throw new AppError('VALIDATION_FAILED', { errors: result.errors });
  return result.fields;
}

export interface StudioArtist extends ArtistRow {
  // The linked member account, its real name and 학교 소속, which club members may see (D15, R51).
  account: LinkedAccount | null;
}

// MyArtist in openapi.yaml: a profile linked to the account, with its club (UC-31).
export interface MyArtist extends StudioArtist {
  club: ArtistClub;
}

const clubNames = new Intl.Collator('ko');

export interface ArtistCreate {
  slug: string;
  name: string;
  tagline?: string | null;
  accountId?: string;
  guestType?: GuestType;
  schoolName?: string;
  bio?: string | null;
  profilePublicConsent?: boolean;
  instagramHandle?: string | null;
  instagramPublicConsent?: boolean;
}

export type ArtistUpdate = Partial<
  Omit<ArtistCreate, 'accountId' | 'schoolName'> & { accountId: string | null; schoolName: string | null }
>;

// UC-03: the club's artist profiles. Officers add, edit and delete them; any member reads them. The
// photo has its own routes (docs/architecture/api.md, 이미지), and the member linked to a profile sets
// its photo from its own page (UC-31).
//
// Checks run in this order: the club exists (404), the account's role (403), the artist (404), the
// guest type and school name (400, R59), the owner fields (403 ARTIST_LINKED), the member to link (422),
// then the constraints (409). The role is
// read without a lock, like every request that changes no role (docs/domain/aggregates.md, 동아리 역할과
// 공연 역할 변경).
@Injectable()
export class ArtistService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ArtistRepository) private readonly artists: ArtistRepository,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ImageUploads) private readonly uploads: ImageUploads,
  ) {}

  // CLUB_MEMBER: by name, then slug.
  list(clubId: string, actorId: string): Promise<StudioArtist[]> {
    return this.transactions.run(async () => {
      await this.existing(clubId);
      if (!(await this.auth.clubRoleOf(clubId, actorId))) throw new AppError('FORBIDDEN');
      return this.withAccounts((await this.artists.list(clubId)).sort(compareArtists));
    });
  }

  // OFFICER. A member's profile is linked to its account (D12); its bio and consent are then that
  // member's to set, unless the officer links its own account (R45).
  create(clubId: string, actorId: string, request: ArtistCreate): Promise<StudioArtist> {
    return this.transactions.run(async () => {
      await this.asOfficer(clubId, actorId);
      const accountId = request.accountId ?? null;
      const guest = guestFields(null, accountId, request);
      const refusal = ownerFieldsRefusal(accountId, actorId, ownerFieldsIn(request));
      if (refusal) throw new AppError(refusal);
      if (accountId) await this.auth.lockMemberToLink(clubId, accountId);
      const artist = await this.artists.insert(clubId, {
        accountId,
        ...guest,
        slug: request.slug,
        name: request.name,
        tagline: request.tagline ?? null,
        bio: request.bio ?? null,
        profilePublicConsent: request.profilePublicConsent ?? false,
        instagramHandle: request.instagramHandle ?? null,
        instagramPublicConsent: request.instagramPublicConsent ?? false,
      });
      return (await this.withAccounts([artist]))[0]!;
    });
  }

  // OFFICER. Only the fields sent change. accountId null takes the link off; the profile then is the
  // officers' to edit again (UC-03 예외 흐름). The guest type and school name follow the link (R59).
  update(clubId: string, actorId: string, artistId: string, request: ArtistUpdate): Promise<StudioArtist> {
    return this.transactions.run(async () => {
      await this.asOfficer(clubId, actorId);
      const artist = await this.artists.lockForEdit(clubId, artistId);
      if (!artist) throw new AppError('NOT_FOUND');
      const linkedAfter = request.accountId === undefined ? artist.accountId : request.accountId;
      const guest = guestFields(artist, linkedAfter, request);
      const refusal = ownerFieldsRefusal(linkedAfter, actorId, ownerFieldsIn(request));
      if (refusal) throw new AppError(refusal);
      if (linkedAfter && linkedAfter !== artist.accountId) await this.auth.lockMemberToLink(clubId, linkedAfter);
      const patch: Partial<ArtistValues> = {
        ...Object.fromEntries(Object.entries(request).filter(([, value]) => value !== undefined)),
        ...guest,
      };
      const updated = await this.artists.update(clubId, artistId, patch);
      if (!updated) throw new AppError('NOT_FOUND');
      return (await this.withAccounts([updated]))[0]!;
    });
  }

  // OFFICER. ARTIST_IN_USE while show records point at the artist (R7).
  remove(clubId: string, actorId: string, artistId: string): Promise<void> {
    return this.transactions.run(async () => {
      await this.asOfficer(clubId, actorId);
      if (!(await this.artists.delete(clubId, artistId))) throw new AppError('NOT_FOUND');
    });
  }

  // OFFICER. A profile linked to another account takes its photo from that account only (R45). The
  // checks run before the image is read and again under the row lock (R46).
  async setPhoto(clubId: string, actorId: string, artistId: string, upload: Buffer): Promise<StudioArtist> {
    await this.transactions.run(() => this.photoTarget(clubId, actorId, artistId, false));
    return this.storePhoto(artistId, upload, () => this.photoTarget(clubId, actorId, artistId, true));
  }

  removePhoto(clubId: string, actorId: string, artistId: string): Promise<StudioArtist> {
    return this.removePhotoOf(() => this.photoTarget(clubId, actorId, artistId, true));
  }

  // UC-31: the profiles linked to the account, by club name and then club slug. One a club (R41).
  listMine(actorId: string): Promise<MyArtist[]> {
    return this.transactions.run(async () => {
      const rows = (await this.artists.linkedWithClubs(actorId)).sort(
        (a, b) => clubNames.compare(a.club.name, b.club.name) || (a.club.slug < b.club.slug ? -1 : a.club.slug > b.club.slug ? 1 : 0),
      );
      return this.withAccounts(rows);
    });
  }

  // UC-31: the linked account sets its own bio, Instagram handle and consents (R45). The row lock comes
  // before the link is read, so an officer taking the link off meanwhile either ran first, and this is
  // 404, or waits until this commits.
  updateMine(actorId: string, artistId: string, patch: OwnerValues): Promise<MyArtist> {
    return this.transactions.run(async () => {
      await this.ownProfile(actorId, artistId, true);
      await this.artists.updateOwned(artistId, patch);
      const [mine] = await this.artists.linkedWithClubs(actorId, artistId);
      return (await this.withAccounts([mine!]))[0]!;
    });
  }

  // UC-31: the member's own profile, in any of its clubs. 404 for a profile not linked to it.
  async setOwnPhoto(actorId: string, artistId: string, upload: Buffer): Promise<StudioArtist> {
    await this.transactions.run(() => this.ownProfile(actorId, artistId, false));
    return this.storePhoto(artistId, upload, () => this.ownProfile(actorId, artistId, true));
  }

  removeOwnPhoto(actorId: string, artistId: string): Promise<StudioArtist> {
    return this.removePhotoOf(() => this.ownProfile(actorId, artistId, true));
  }

  // target() checks and locks the profile inside the transaction that writes the new key.
  private async storePhoto(artistId: string, upload: Buffer, target: () => Promise<ArtistRow>): Promise<StudioArtist> {
    const image = await prepareImage(upload, 'photo');
    return this.uploads.store(`artists/${artistId}/photo`, image, async (photoKey) => {
      const artist = await target();
      const updated = await this.artists.setPhoto(artistId, photoKey);
      return { result: (await this.withAccounts([updated]))[0]!, replacedKey: artist.photoKey };
    });
  }

  // Without a photo there is nothing to remove, and the profile comes back as it is.
  private removePhotoOf(target: () => Promise<ArtistRow>): Promise<StudioArtist> {
    return this.transactions.run(async () => {
      const artist = await target();
      if (!artist.photoKey) return (await this.withAccounts([artist]))[0]!;
      const updated = await this.artists.setPhoto(artist.artistId, null);
      this.uploads.discardAfterCommit(artist.photoKey);
      return (await this.withAccounts([updated]))[0]!;
    });
  }

  private async photoTarget(clubId: string, actorId: string, artistId: string, lock: boolean): Promise<ArtistRow> {
    await this.asOfficer(clubId, actorId);
    const artist = lock ? await this.artists.lockForEdit(clubId, artistId) : await this.artists.find(clubId, artistId);
    if (!artist) throw new AppError('NOT_FOUND');
    const refusal = ownerFieldsRefusal(artist.accountId, actorId, ['photo']);
    if (refusal) throw new AppError(refusal);
    return artist;
  }

  private async ownProfile(actorId: string, artistId: string, lock: boolean): Promise<ArtistRow> {
    const artist = await this.artists.findLinked(artistId, actorId, lock);
    if (!artist) throw new AppError('NOT_FOUND');
    return artist;
  }

  private async withAccounts<T extends ArtistRow>(rows: T[]): Promise<(T & { account: LinkedAccount | null })[]> {
    const ids = rows.flatMap(({ accountId }) => (accountId ? [accountId] : []));
    const accounts = new Map((await this.auth.linkedAccountsOf(ids)).map((account) => [account.accountId, account]));
    return rows.map((row) => ({ ...row, account: (row.accountId && accounts.get(row.accountId)) || null }));
  }

  private async existing(clubId: string): Promise<void> {
    if (!(await this.clubs.find(clubId))) throw new AppError('NOT_FOUND');
  }

  private async asOfficer(clubId: string, actorId: string): Promise<void> {
    await this.existing(clubId);
    if (!isOfficer(await this.auth.clubRoleOf(clubId, actorId))) throw new AppError('FORBIDDEN');
  }
}
