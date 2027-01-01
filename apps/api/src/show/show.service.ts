import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade } from '../auth/auth.facade.js';
import { ClubFacade } from '../club/club.facade.js';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import { prepareImage, samplePixels } from '../storage/image.js';
import { ImageUploads } from '../storage/image-uploads.js';
import { accentAfterPoster, accentAfterPosterRemoved, posterColorOf } from './domain/poster-color.js';
import { publishRefusal, readiness, type BookingReadiness, type Readiness } from './domain/publish.js';
import { showPhase } from './domain/show-phase.js';
import { hasPhotoRoom, nextPhotoPosition } from './domain/show-photos.js';
import { refusal, updateGuard, type ShowPatch } from './domain/show-update.js';
import { BookingReadinessPort } from './booking-readiness.port.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowRepository, type NewShow, type ShowPhotoRow, type ShowRow } from './show.repository.js';

// UC-04: making a show and changing its info. UC-07: publishing it. Show roles and the club role in the show's club are
// read from the database on every request through the auth facade; a role in another show or club
// does not count (docs/architecture/api.md, 공연별 권한).
//
// Checks run in this order: the club or show exists (404), then the account's role (403), then the rule.
@Injectable()
export class ShowService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(ImageUploads) private readonly uploads: ImageUploads,
    @Inject(ShowAccessService) private readonly access: ShowAccessService,
    @Inject(BookingReadinessPort) private readonly booking: BookingReadinessPort,
  ) {}

  // PRESIDENT: only the president makes a show (D9). The show, its empty cue sheet and its lead are
  // made in one transaction, so a show never exists without a lead (R3). The lead is the member the
  // president named, or the president (UC-04 step 3); it is checked under the member lock, so a
  // member expelled meanwhile is refused (R4).
  create(clubId: string, accountId: string, values: NewShow, leadAccountId: string | null): Promise<ShowRow> {
    return this.transactions.run(async () => {
      const [club] = await this.clubs.summaries([clubId]);
      if (!club) throw new AppError('NOT_FOUND');
      await this.auth.lockAsPresident(clubId, accountId);
      const leadId = leadAccountId ?? accountId;
      if (leadId !== accountId) await this.auth.requireClubMember(clubId, leadId);
      const show = await this.shows.create(clubId, values);
      if (!show) throw new AppError('ALREADY_EXISTS', { field: 'slug' });
      await this.shows.createCueSheet(show.showId);
      await this.auth.addFirstLead(show.showId, clubId, leadId);
      return show;
    });
  }

  // SHOW_PARTICIPANT or OFFICER: any role in this show, or an officer of its club.
  get(showId: string, accountId: string): Promise<ShowRow> {
    return this.transactions.run(async () => {
      const show = await this.existing(showId);
      await this.access.require(show, accountId, ['SHOW_PARTICIPANT', 'OFFICER']);
      return show;
    });
  }

  // LEAD or OFFICER. After publishing the mode stays (R10) and the date and venue stay set; the end
  // comes after the start (R48); an ended show is not changed (decision 16). The clock is read once, so
  // the guard and the refusal judge the same instant. The row is locked first: a schedule refused now
  // may be allowed a moment later (another request moves the end), so the reason must be read from the
  // very row the guard saw. A publish waiting on the lock is seen once it commits.
  update(showId: string, accountId: string, patch: ShowPatch): Promise<ShowRow> {
    return this.transactions.run(async () => {
      const now = new Date();
      const show = await this.shows.lock(showId);
      if (!show) throw new AppError('NOT_FOUND');
      await this.access.require(show, accountId, ['LEAD', 'OFFICER']);
      const updated = await this.shows.update(showId, patch, updateGuard(patch, now));
      if (updated) return updated;
      const reason = refusal(show, patch, now);
      if (!reason) throw new Error('a guarded show update changed no row for no reason');
      const { code, ...fields } = reason;
      throw new AppError(code, fields);
    });
  }

  // LEAD or OFFICER. Publishing opens the show page and the performer pages and fixes the ticketing
  // mode (R10). It needs the publish conditions, the booking of a show with free tickets included (R58).
  // The row is locked before the booking is read: a ticket allocation save share-locks the same row
  // first, so one of the two sees the other finished (docs/adr/0015-publish-readiness-port.md).
  publish(showId: string, accountId: string): Promise<ShowRow> {
    return this.transactions.run(async () => {
      const show = await this.shows.lock(showId);
      if (!show) throw new AppError('NOT_FOUND');
      await this.access.require(show, accountId, ['LEAD', 'OFFICER']);
      const reason = publishRefusal(show, await this.bookingOf(show));
      if (reason) {
        const { code, ...fields } = reason;
        throw new AppError(code, fields);
      }
      const published = await this.shows.publish(showId);
      if (!published) throw new Error('a locked draft that meets the conditions was not published');
      return published;
    });
  }

  // The publish readiness of a show as a response gives it (D41): read now, not under the lock of the
  // change that made the response, so it shows what a publish would find next.
  readiness(show: ShowRow): Promise<Readiness> {
    return this.transactions.run(async () => readiness(show, await this.bookingOf(show)));
  }

  // The booking publishing needs. A show without tickets has none to read.
  private bookingOf(show: ShowRow): Promise<BookingReadiness | undefined> {
    if (show.ticketingMode === 'NONE') return Promise.resolve(undefined);
    return this.booking.read(show.showId);
  }

  // LEAD or OFFICER, like a show update; an ended show keeps its poster. The role is checked before the
  // image is read and again under the row lock. The poster color is picked from the new poster and
  // becomes the accent if the accent was automatic (R46, R47, docs/architecture/api.md 이미지).
  async setPoster(showId: string, accountId: string, upload: Buffer): Promise<ShowRow> {
    await this.transactions.run(() => this.imageTarget(showId, accountId, false));
    const image = await prepareImage(upload, 'poster');
    const posterColor = posterColorOf(await samplePixels(image));
    return this.uploads.store(`shows/${showId}/poster`, image, async (posterKey) => {
      const show = await this.imageTarget(showId, accountId, true);
      const accentColor = accentAfterPoster(show.accentColor, show.posterColor, posterColor);
      const result = await this.shows.setPoster(showId, { posterKey, posterColor, accentColor });
      return { result, replacedKey: show.posterKey };
    });
  }

  // LEAD or OFFICER. Without a poster there is nothing to remove, and the show comes back as it is.
  removePoster(showId: string, accountId: string): Promise<ShowRow> {
    return this.transactions.run(async () => {
      const show = await this.imageTarget(showId, accountId, true);
      if (show.posterKey === null && show.posterColor === null) return show;
      const accentColor = accentAfterPosterRemoved(show.accentColor, show.posterColor);
      const updated = await this.shows.setPoster(showId, { posterKey: null, posterColor: null, accentColor });
      if (show.posterKey) this.uploads.discardAfterCommit(show.posterKey);
      return updated;
    });
  }

  // LEAD or OFFICER, like the poster. The photos are counted before the image is read, so a ninth is
  // refused without decoding it, and again under the show row lock, so two uploads to a show with seven
  // leave eight (R60). The new photo goes after the largest position.
  async addPhoto(showId: string, accountId: string, upload: Buffer): Promise<ShowRow> {
    await this.transactions.run(async () => this.photoRoom(await this.imageTarget(showId, accountId, false)));
    const image = await prepareImage(upload, 'photo');
    return this.uploads.store(`shows/${showId}/photos`, image, async (objectKey) => {
      const show = await this.imageTarget(showId, accountId, true);
      const photos = await this.photoRoom(show);
      await this.shows.addPhoto(showId, objectKey, nextPhotoPosition(photos.map((photo) => photo.position)));
      return { result: show, replacedKey: null };
    });
  }

  // LEAD or OFFICER. A photo the show does not have, one taken away already included, changes nothing.
  removePhoto(showId: string, accountId: string, photoId: string): Promise<ShowRow> {
    return this.transactions.run(async () => {
      const show = await this.imageTarget(showId, accountId, true);
      const objectKey = await this.shows.removePhoto(showId, photoId);
      if (objectKey) this.uploads.discardAfterCommit(objectKey);
      return show;
    });
  }

  // The show photos as a response gives them, read after the change that made the response.
  photos(showId: string): Promise<ShowPhotoRow[]> {
    return this.transactions.run(() => this.shows.photos(showId));
  }

  private async photoRoom(show: ShowRow): Promise<ShowPhotoRow[]> {
    const photos = await this.shows.photos(show.showId);
    if (!hasPhotoRoom(photos.length)) throw new AppError('SHOW_PHOTO_LIMIT_REACHED');
    return photos;
  }

  // The show whose poster or photos change: it exists (404), the account is its lead or an officer of its
  // club (403), and it has not ended by this server's clock (409, decision 16).
  private async imageTarget(showId: string, accountId: string, lock: boolean): Promise<ShowRow> {
    const show = lock ? await this.shows.lock(showId) : await this.shows.find(showId);
    if (!show) throw new AppError('NOT_FOUND');
    await this.access.require(show, accountId, ['LEAD', 'OFFICER']);
    const phase = showPhase(show, new Date());
    if (phase === 'ENDED') throw new AppError('INVALID_SHOW_STATUS', { showStatus: show.status, showPhase: phase });
    return show;
  }

  private async existing(showId: string): Promise<ShowRow> {
    const show = await this.shows.find(showId);
    if (!show) throw new AppError('NOT_FOUND');
    return show;
  }
}
