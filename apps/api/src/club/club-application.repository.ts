import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { clubApplications } from './club.schema.js';
import type { ClubApplicationStatus, ClubGenre } from './domain/club-application.js';

export interface ClubApplicationRow {
  applicationId: string;
  accountId: string;
  slug: string;
  name: string;
  genre: ClubGenre;
  description: string | null;
  // D56. Applications filed before migration 0020 have none; their school name is what was typed.
  campusId: string | null;
  schoolName: string;
  schoolEmail: string;
  // Both are set on every application filed since migration 0014 (D51). An earlier one had a single
  // official link, kept in the column its host fits.
  homepageUrl: string | null;
  instagramUrl: string | null;
  presidentPostLink: string | null;
  note: string;
  previousApplicationId: string | null;
  status: ClubApplicationStatus;
  rejectReason: string | null;
  decidedByAccountId: string | null;
  decidedAt: Date | null;
  clubId: string | null;
  createdAt: Date;
}

export interface ClubApplicationInput {
  accountId: string;
  slug: string;
  name: string;
  genre: ClubGenre;
  description: string | null;
  campusId: string;
  // The campus's display name when filed (D56).
  schoolName: string;
  schoolEmail: string;
  homepageUrl: string;
  instagramUrl: string;
  presidentPostLink: string | null;
  note: string;
  previousApplicationId: string | null;
}

const columns = {
  applicationId: clubApplications.id,
  accountId: clubApplications.accountId,
  slug: clubApplications.slug,
  name: clubApplications.name,
  genre: clubApplications.genre,
  description: clubApplications.description,
  campusId: clubApplications.campusId,
  schoolName: clubApplications.schoolName,
  schoolEmail: clubApplications.schoolEmail,
  homepageUrl: clubApplications.homepageUrl,
  instagramUrl: clubApplications.instagramUrl,
  presidentPostLink: clubApplications.presidentPostLink,
  note: clubApplications.note,
  previousApplicationId: clubApplications.previousApplicationId,
  status: clubApplications.status,
  rejectReason: clubApplications.rejectReason,
  decidedByAccountId: clubApplications.decidedByAccountId,
  decidedAt: clubApplications.decidedAt,
  clubId: clubApplications.clubId,
  createdAt: clubApplications.createdAt,
};

const now = sql`statement_timestamp()`;
const pending = (id: string) => and(eq(clubApplications.id, id), eq(clubApplications.status, 'PENDING'));

@Injectable()
export class ClubApplicationRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  // Returns nothing if the account already has a pending application (R42) or a pending application
  // holds the slug (R43): the two partial UNIQUE indexes decide, so requests at once leave one.
  // An insert that meets a row an unfinished decision is changing waits for that decision first.
  async insert(values: ClubApplicationInput): Promise<ClubApplicationRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(clubApplications)
      .values(values)
      .onConflictDoNothing()
      .returning(columns);
    return row;
  }

  async hasPending(accountId: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .select({ id: clubApplications.id })
      .from(clubApplications)
      .where(and(eq(clubApplications.accountId, accountId), eq(clubApplications.status, 'PENDING')));
    return rows.length > 0;
  }

  // The applicant's own applications, newest first.
  ofAccount(accountId: string): Promise<ClubApplicationRow[]> {
    return this.transactions
      .executor()
      .select(columns)
      .from(clubApplications)
      .where(eq(clubApplications.accountId, accountId))
      .orderBy(desc(clubApplications.createdAt), desc(clubApplications.id));
  }

  // The admin queue, oldest first so the first application filed is checked first.
  withStatus(status: ClubApplicationStatus): Promise<ClubApplicationRow[]> {
    return this.transactions
      .executor()
      .select(columns)
      .from(clubApplications)
      .where(eq(clubApplications.status, status))
      .orderBy(asc(clubApplications.createdAt), asc(clubApplications.id));
  }

  // One of the account's own applications. Another account's is as missing as one that is not there.
  async findOwn(applicationId: string, accountId: string): Promise<ClubApplicationRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(columns)
      .from(clubApplications)
      .where(and(eq(clubApplications.id, applicationId), eq(clubApplications.accountId, accountId)));
    return row;
  }

  async find(applicationId: string): Promise<ClubApplicationRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(columns)
      .from(clubApplications)
      .where(eq(clubApplications.id, applicationId));
    return row;
  }

  // The approved application of each club, for the school link screen (S184). Clubs made before D13
  // have none.
  approvedOfClubs(clubIds: readonly string[]): Promise<{ clubId: string; schoolName: string; schoolEmail: string }[]> {
    if (clubIds.length === 0) return Promise.resolve([]);
    return this.transactions
      .executor()
      .select({ clubId: sql<string>`${clubApplications.clubId}`, schoolName: clubApplications.schoolName, schoolEmail: clubApplications.schoolEmail })
      .from(clubApplications)
      .where(and(inArray(clubApplications.clubId, [...clubIds]), eq(clubApplications.status, 'APPROVED')));
  }

  // R44: the decision holds the row until its transaction ends, so a second decision waits and then
  // reads the status the first one wrote. NO KEY UPDATE is enough: the key does not change.
  async lockForDecision(applicationId: string): Promise<ClubApplicationRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select(columns)
      .from(clubApplications)
      .where(eq(clubApplications.id, applicationId))
      .for('no key update');
    return row;
  }

  // Both decisions write only while the row is still pending (R44). Return nothing otherwise.
  async approve(applicationId: string, adminId: string, clubId: string): Promise<ClubApplicationRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(clubApplications)
      .set({ status: 'APPROVED', decidedByAccountId: adminId, decidedAt: now, clubId })
      .where(pending(applicationId))
      .returning(columns);
    return row;
  }

  async reject(applicationId: string, adminId: string, reason: string): Promise<ClubApplicationRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .update(clubApplications)
      .set({ status: 'REJECTED', decidedByAccountId: adminId, decidedAt: now, rejectReason: reason })
      .where(pending(applicationId))
      .returning(columns);
    return row;
  }
}
