import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade } from '../auth/auth.facade.js';
import { ClubFacade } from '../club/club.facade.js';
import { AppError } from '../common/app-error.js';
import { CommitEvents } from '../common/commit-events.js';
import { TransactionService } from '../database/transaction.service.js';
import { CueSheetRepository } from './cue-sheet.repository.js';
import { planSave, studioCueSheet, type CueSheetRoot, type SegmentInput, type StudioCueSheet } from './domain/cue-sheet.js';
import { ShowRepository, type ShowRow } from './show.repository.js';

export interface CueSheetSave {
  cueSheetVersion: number;
  segments: SegmentInput[];
}

// UC-06: reading and saving the cue sheet. Officers of the show's club and staff of the show use both
// routes (openapi.yaml x-stage-roles); staff change the stage plan only (D9, D10). Artists see the
// setlist on the show page, not here.
//
// A save runs its checks in this order: the show exists (404), the role (403), then under the cue sheet
// root lock the show has not ended (R16), the version (R14), the segments named, the staff rule, R13 and
// the artists cast (R17).
@Injectable()
export class CueSheetService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(CueSheetRepository) private readonly cueSheets: CueSheetRepository,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(CommitEvents) private readonly events: CommitEvents,
  ) {}

  get(showId: string, accountId: string): Promise<StudioCueSheet> {
    return this.transactions.run(async () => {
      const show = await this.existing(showId);
      await this.auth.requireShowAccess(show, accountId, ['OFFICER', 'STAFF']);
      // The version is read before the segments. Each statement sees what had committed when it began,
      // so the segments are at least as new as the version: a save from this read can meet a needless
      // conflict, never overwrite a save it did not see.
      const root = await this.cueSheets.root(showId);
      if (!root) throw new Error('a show has no cue sheet root');
      return this.view(show, root);
    });
  }

  save(showId: string, accountId: string, request: CueSheetSave): Promise<StudioCueSheet> {
    return this.transactions.run(async () => {
      const found = await this.existing(showId);
      const access = await this.auth.requireShowAccess(found, accountId, ['OFFICER', 'STAFF']);
      const root = await this.cueSheets.lockRoot(showId);
      if (!root) throw new Error('a show has no cue sheet root');
      // Read again under the lock: a show end that held it has committed by now (R16).
      const show = await this.existing(showId);
      if (show.status === 'ENDED') throw new AppError('INVALID_SHOW_STATUS', { showStatus: show.status });
      if (root.version !== request.cueSheetVersion) {
        throw new AppError('CUE_SHEET_VERSION_CONFLICT', { cueSheet: await this.view(show, root) });
      }
      // The live commands change segment states without raising the version, so R13 is judged on the
      // segments as they are now, not on the version the requester saw (aggregates.md, 큐시트 버전 충돌).
      const current = await this.cueSheets.segments(showId);
      const editor = access.includes('OFFICER') ? 'OFFICER' : 'STAFF';
      const plan = planSave(current.segments, current.cast, request.segments, editor);
      if ('code' in plan) {
        const { code, ...fields } = plan;
        throw new AppError(code, fields);
      }
      const cast = await this.clubs.artistRefs(show.clubId, plan.artistIds);
      if (cast.length !== plan.artistIds.length) throw new AppError('REFERENCE_NOT_FOUND', { field: 'artistIds' });
      await this.cueSheets.apply(showId, plan);
      const saved = await this.cueSheets.bump(showId, root.version);
      this.events.publish({ kind: 'CUE_SHEET_CHANGED', showId, cueSheetVersion: saved.version });
      return this.view(show, saved);
    });
  }

  private async view(show: ShowRow, root: CueSheetRoot): Promise<StudioCueSheet> {
    const { segments, cast } = await this.cueSheets.segments(show.showId);
    const names = await this.clubs.artistRefs(show.clubId, [...new Set(cast.map((appearance) => appearance.artistId))]);
    return studioCueSheet(show, root, segments, cast, names);
  }

  private async existing(showId: string): Promise<ShowRow> {
    const show = await this.shows.find(showId);
    if (!show) throw new AppError('NOT_FOUND');
    return show;
  }
}
