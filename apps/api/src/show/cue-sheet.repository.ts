import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { foreignKeyViolation, violation } from '../database/constraint.js';
import { TransactionService } from '../database/transaction.service.js';
import { uuidv7 } from '../database/uuid.js';
import type { Appearance, CueSheetRoot, SavePlan, StoredSegment } from './domain/cue-sheet.js';
import { appearances, cueSheets, segments } from './show.schema.js';

const rootColumns = { version: cueSheets.version, updatedAt: cueSheets.updatedAt };

const segmentColumns = {
  segmentId: segments.id,
  position: segments.position,
  title: segments.title,
  expectedDuration: segments.expectedDuration,
  changeoverDuration: segments.changeoverDuration,
  status: segments.status,
  startedAt: segments.startedAt,
  endedAt: segments.endedAt,
  micCount: segments.micCount,
  soundFileName: segments.soundFileName,
  lightingRequest: segments.lightingRequest,
  changeoverNote: segments.changeoverNote,
  staffNote: segments.staffNote,
  rehearsalPosition: segments.rehearsalPosition,
  performerReady: segments.performerReady,
};

@Injectable()
export class CueSheetRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  async root(showId: string): Promise<CueSheetRoot | undefined> {
    const [row] = await this.transactions.executor().select(rootColumns).from(cueSheets).where(eq(cueSheets.showId, showId));
    return row;
  }

  // The cue sheet root, locked for the rest of the transaction. Saves, live commands and the show end
  // take this lock first (docs/domain/aggregates.md, 잠금 순서), so the segments read after it stay as
  // they are until this transaction ends (R12–R16). FOR NO KEY UPDATE lets segments that point at the
  // root be written meanwhile (docs/architecture/erd.md, 잠금과 외래 키).
  async lockRoot(showId: string): Promise<CueSheetRoot | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(rootColumns)
      .from(cueSheets)
      .where(eq(cueSheets.showId, showId))
      .for('no key update');
    return row;
  }

  async segments(showId: string): Promise<{ segments: StoredSegment[]; cast: Appearance[] }> {
    const rows = await this.transactions
      .executor()
      .select(segmentColumns)
      .from(segments)
      .where(eq(segments.showId, showId))
      .orderBy(asc(segments.position));
    if (rows.length === 0) return { segments: [], cast: [] };
    const cast = await this.transactions
      .executor()
      .select({ segmentId: appearances.segmentId, artistId: appearances.artistId })
      .from(appearances)
      .where(inArray(appearances.segmentId, rows.map((row) => row.segmentId)));
    return { segments: rows, cast };
  }

  // Writes a planned save, under the root lock. Positions overlap while segments move; the UNIQUE on
  // (show_id, position) is checked at commit (R11). An artist deleted after the club facade found it
  // fails the foreign key of its appearance: REFERENCE_NOT_FOUND, in a savepoint so the transaction can
  // go on to answer.
  async apply(showId: string, plan: SavePlan): Promise<void> {
    try {
      await this.transactions.savepoint(async () => {
        const db = this.transactions.executor();
        if (plan.deleted.length > 0) {
          // R13 has been checked against the rows read under the lock; the status condition is the
          // last guard that only segments that have not started go.
          const gone = await db
            .delete(segments)
            .where(and(eq(segments.showId, showId), inArray(segments.id, plan.deleted), eq(segments.status, 'SCHEDULED')))
            .returning({ segmentId: segments.id });
          if (gone.length !== plan.deleted.length) throw new Error('a planned delete found a segment that has started');
        }
        for (const { segmentId, position, values } of plan.changed) {
          const updated = await db
            .update(segments)
            .set({ ...values, position, updatedAt: sql`now()` })
            .where(and(eq(segments.id, segmentId), eq(segments.showId, showId)))
            .returning({ segmentId: segments.id });
          if (updated.length !== 1) throw new Error('a planned change found no segment');
        }
        const cast = [...plan.castAdded];
        if (plan.added.length > 0) {
          const rows = plan.added.map(({ position, values, artistIds }) => {
            const segmentId = uuidv7();
            for (const artistId of artistIds) cast.push({ segmentId, artistId });
            return { id: segmentId, showId, position, ...values };
          });
          await db.insert(segments).values(rows);
        }
        const removed = new Map<string, string[]>();
        for (const { segmentId, artistId } of plan.castRemoved) {
          removed.set(segmentId, [...(removed.get(segmentId) ?? []), artistId]);
        }
        for (const [segmentId, artistIds] of removed) {
          await db
            .delete(appearances)
            .where(and(eq(appearances.segmentId, segmentId), inArray(appearances.artistId, artistIds)));
        }
        if (cast.length > 0) await db.insert(appearances).values(cast);
      });
    } catch (error) {
      const found = violation(error);
      if (found?.code === foreignKeyViolation && found.constraint === 'appearances_artist_id_fkey') {
        throw new AppError('REFERENCE_NOT_FOUND', { field: 'artistIds' });
      }
      throw error;
    }
  }

  // R14: one save raises the version by one, only from the version the requester saw. The root is
  // locked and the version compared already, so this always changes the row.
  async bump(showId: string, seen: number): Promise<CueSheetRoot> {
    const [row] = await this.transactions
      .executor()
      .update(cueSheets)
      .set({ version: sql`${cueSheets.version} + 1`, updatedAt: sql`now()` })
      .where(and(eq(cueSheets.showId, showId), eq(cueSheets.version, seen)))
      .returning(rootColumns);
    if (!row) throw new Error('the locked cue sheet root changed its version');
    return row;
  }
}
