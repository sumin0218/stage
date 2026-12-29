import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, isOfficer } from '../auth/auth.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { ArtistRepository, type ArtistRow, type ArtistValues } from './artist.repository.js';
import { ClubRepository } from './club.repository.js';
import { compareArtists, ownerFieldsIn, ownerFieldsRefusal } from './domain/artist.js';

export interface StudioArtist extends ArtistRow {
  // The linked member account and its real name, which club members may see (D15).
  account: { accountId: string; name: string } | null;
}

export interface ArtistCreate {
  slug: string;
  name: string;
  accountId?: string;
  bio?: string | null;
  photoPublicConsent?: boolean;
  bioPublicConsent?: boolean;
}

export type ArtistUpdate = Partial<Omit<ArtistCreate, 'accountId'> & { accountId: string | null }>;

// UC-03: the club's artist profiles. Officers add, edit and delete them; any member reads them. Photos
// come with the upload routes (#29), so photoKey stays empty for now.
//
// Checks run in this order: the club exists (404), the account's role (403), the artist (404), the
// owner fields (403 ARTIST_LINKED), the member to link (422), then the constraints (409). The role is
// read without a lock, like every request that changes no role (docs/domain/aggregates.md, 동아리 역할과
// 공연 역할 변경).
@Injectable()
export class ArtistService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ArtistRepository) private readonly artists: ArtistRepository,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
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
      const refusal = ownerFieldsRefusal(accountId, actorId, ownerFieldsIn(request));
      if (refusal) throw new AppError(refusal);
      if (accountId) await this.auth.lockMemberToLink(clubId, accountId);
      const artist = await this.artists.insert(clubId, {
        accountId,
        slug: request.slug,
        name: request.name,
        bio: request.bio ?? null,
        photoPublicConsent: request.photoPublicConsent ?? false,
        bioPublicConsent: request.bioPublicConsent ?? false,
      });
      return (await this.withAccounts([artist]))[0]!;
    });
  }

  // OFFICER. Only the fields sent change. accountId null takes the link off; the profile then is the
  // officers' to edit again (UC-03 예외 흐름).
  update(clubId: string, actorId: string, artistId: string, request: ArtistUpdate): Promise<StudioArtist> {
    return this.transactions.run(async () => {
      await this.asOfficer(clubId, actorId);
      const artist = await this.artists.lockForEdit(clubId, artistId);
      if (!artist) throw new AppError('NOT_FOUND');
      const linkedAfter = request.accountId === undefined ? artist.accountId : request.accountId;
      const refusal = ownerFieldsRefusal(linkedAfter, actorId, ownerFieldsIn(request));
      if (refusal) throw new AppError(refusal);
      if (linkedAfter && linkedAfter !== artist.accountId) await this.auth.lockMemberToLink(clubId, linkedAfter);
      const patch: Partial<ArtistValues> = Object.fromEntries(
        Object.entries(request).filter(([, value]) => value !== undefined),
      );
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

  private async withAccounts(rows: ArtistRow[]): Promise<StudioArtist[]> {
    const ids = [...new Set(rows.flatMap(({ accountId }) => (accountId ? [accountId] : [])))];
    const names = new Map((await this.auth.accountsOf(ids)).map(({ accountId, name }) => [accountId, name]));
    return rows.map((row) => {
      const name = row.accountId ? names.get(row.accountId) : undefined;
      return { ...row, account: row.accountId && name !== undefined ? { accountId: row.accountId, name } : null };
    });
  }

  private async existing(clubId: string): Promise<void> {
    if (!(await this.clubs.find(clubId))) throw new AppError('NOT_FOUND');
  }

  private async asOfficer(clubId: string, actorId: string): Promise<void> {
    await this.existing(clubId);
    if (!isOfficer(await this.auth.clubRoleOf(clubId, actorId))) throw new AppError('FORBIDDEN');
  }
}
