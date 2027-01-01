// Constraint tests against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// Every test runs in a transaction that is rolled back, so no rows are left behind.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';
import { and, DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { requireDatabaseUrl } from '../../src/config.js';
import { DatabaseService } from '../../src/database/database.service.js';
import {
  accounts,
  checkIns,
  clubApplications,
  clubJoinLinks,
  clubMembers,
  clubs,
  cueSheets,
  idempotencyKeys,
  inventories,
  inviteLinks,
  liveLogs,
  segments,
  showParticipants,
  showPhotos,
  shows,
  ticketAllocations,
  tickets,
  ticketType,
} from '../../src/database/schema.js';

const database = new DatabaseService(requireDatabaseUrl());
const db = database.db!;
after(() => database.onModuleDestroy());

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

class Rollback extends Error {}

async function inRollback(run: (tx: Tx) => Promise<void>) {
  await assert.rejects(
    db.transaction(async (tx) => {
      await run(tx);
      throw new Rollback();
    }),
    Rollback,
  );
}

function causeOf(error: unknown) {
  return (error instanceof DrizzleQueryError ? error.cause : error) as { code?: string; constraint?: string; message: string };
}

// Runs the statement in a savepoint and expects PostgreSQL to reject it through the named constraint.
async function rejects(tx: Tx, constraint: string, run: (sp: Tx) => Promise<unknown>) {
  await assert.rejects(
    tx.transaction(async (sp) => {
      await run(sp);
    }),
    (error) => {
      assert.equal(causeOf(error).constraint, constraint);
      return true;
    },
  );
}

const token = () => randomBytes(32).toString('base64url');

async function seedShow(tx: Tx, prefix: string) {
  const [lead] = await tx
    .insert(accounts)
    .values({ email: `${prefix}-lead@example.com`, name: 'Lead', passwordHash: 'not-a-real-hash' })
    .returning();
  const [club] = await tx.insert(clubs).values({ genre: 'HIP_HOP', slug: `${prefix}-club`, name: 'Club' }).returning();
  await tx.insert(clubMembers).values({ clubId: club.id, accountId: lead.id, role: 'PRESIDENT' });
  const [show] = await tx
    .insert(shows)
    .values({ clubId: club.id, slug: `${prefix}-show`, name: 'Show', ticketingMode: 'FREE_GENERAL_ADMISSION' })
    .returning();
  await tx.insert(cueSheets).values({ showId: show.id });
  await tx.insert(inventories).values({ showId: show.id, capacity: 40 });
  await tx
    .insert(ticketAllocations)
    .values(ticketType.enumValues.map((type) => ({ showId: show.id, ticketType: type, allocation: 10 })));
  return { leadId: lead.id, clubId: club.id, showId: show.id };
}

const generalTicket = (showId: string, verifiedEmail: string) => ({
  showId,
  ticketType: 'GENERAL' as const,
  verifiedEmail,
  qrToken: token(),
});

describe('club members', () => {
  test('a club has at most one president (R2)', () =>
    inRollback(async (tx) => {
      const { clubId } = await seedShow(tx, 'a');
      const [next] = await tx
        .insert(accounts)
        .values({ email: 'a-next@example.com', name: 'Next', passwordHash: 'not-a-real-hash' })
        .returning();
      await rejects(tx, 'club_members_club_id_key', (sp) =>
        sp.insert(clubMembers).values({ clubId, accountId: next.id, role: 'PRESIDENT' }),
      );
      // Officers are not limited, and another club has its own president.
      await tx.insert(clubMembers).values({ clubId, accountId: next.id, role: 'OFFICER' });
      const [other] = await tx.insert(clubs).values({ genre: 'HIP_HOP', slug: 'a-other-club', name: 'Other' }).returning();
      await tx.insert(clubMembers).values({ clubId: other.id, accountId: next.id, role: 'PRESIDENT' });
    }));

  test('a club has at most one live join link, and link token hashes are unique (R40)', () =>
    inRollback(async (tx) => {
      const { clubId } = await seedShow(tx, 'j');
      const [officer] = await tx
        .insert(accounts)
        .values({ email: 'j-officer@example.com', name: 'Officer', passwordHash: 'not-a-real-hash' })
        .returning();
      const link = (tokenHash = token()) => ({ clubId, createdByAccountId: officer.id, tokenHash });
      const [first] = await tx.insert(clubJoinLinks).values(link()).returning();
      await rejects(tx, 'club_join_links_club_id_key', (sp) => sp.insert(clubJoinLinks).values(link()));
      // A link turned off frees the club for a new one, and stays as a record.
      await tx.update(clubJoinLinks).set({ disabledAt: sql`now()` }).where(eq(clubJoinLinks.id, first.id));
      await tx.insert(clubJoinLinks).values(link());
      const [other] = await tx.insert(clubs).values({ genre: 'HIP_HOP', slug: 'j-other-club', name: 'Other' }).returning();
      await rejects(tx, 'club_join_links_token_hash_key', (sp) =>
        sp.insert(clubJoinLinks).values({ ...link(first.tokenHash), clubId: other.id }),
      );
    }));
});

describe('club applications', () => {
  async function seedApplicant(tx: Tx, prefix: string) {
    const [applicant] = await tx
      .insert(accounts)
      .values({ email: `${prefix}-applicant@example.com`, name: 'Applicant', passwordHash: 'not-a-real-hash' })
      .returning();
    const [admin] = await tx
      .insert(accounts)
      .values({ email: `${prefix}-admin@example.com`, name: 'Admin', passwordHash: 'not-a-real-hash' })
      .returning();
    const values = {
      accountId: applicant.id,
      slug: `${prefix}-club`,
      name: 'Club',
      genre: 'HIP_HOP' as const,
      schoolName: '경희대학교',
      schoolEmail: `${prefix}@khu.ac.kr`,
      homepageUrl: 'https://rapin.example.com',
      instagramUrl: 'https://instagram.com/rapin',
      note: '회장, 2027년 1학기',
    };
    return { applicantId: applicant.id, adminId: admin.id, values };
  }

  test('one pending application per account and per slug; decided ones free both (R42, R43)', () =>
    inRollback(async (tx) => {
      const { adminId, values } = await seedApplicant(tx, 'ca1');
      const [first] = await tx.insert(clubApplications).values(values).returning();
      await rejects(tx, 'club_applications_account_id_key', (sp) =>
        sp.insert(clubApplications).values({ ...values, slug: 'ca1-other' }),
      );
      const { values: other } = await seedApplicant(tx, 'ca1b');
      await rejects(tx, 'club_applications_slug_key', (sp) =>
        sp.insert(clubApplications).values({ ...other, slug: values.slug }),
      );
      await tx
        .update(clubApplications)
        .set({ status: 'REJECTED', rejectReason: '확인할 수 없음', decidedByAccountId: adminId, decidedAt: sql`now()` })
        .where(eq(clubApplications.id, first.id));
      await tx.insert(clubApplications).values(values);
    }));

  test('the decision columns match the status (R44)', () =>
    inRollback(async (tx) => {
      const { adminId, values } = await seedApplicant(tx, 'ca2');
      const [row] = await tx.insert(clubApplications).values(values).returning();
      const decided = { decidedByAccountId: adminId, decidedAt: sql`now()` };
      const [club] = await tx.insert(clubs).values({ genre: 'HIP_HOP', slug: 'ca2-club', name: 'Club' }).returning();
      for (const [constraint, change] of [
        ['club_applications_status_check', { status: 'APPROVED' as const }],
        ['club_applications_status_check', { status: 'APPROVED' as const, decidedByAccountId: adminId }],
        ['club_applications_status_check', { status: 'REJECTED' as const, rejectReason: '이유' }],
        ['club_applications_status_check', { status: 'REJECTED' as const, ...decided, rejectReason: '이유', clubId: club.id }],
        ['club_applications_status_check', { clubId: club.id }],
        ['club_applications_reject_reason_check', { status: 'REJECTED' as const, ...decided }],
        ['club_applications_reject_reason_check', { status: 'APPROVED' as const, ...decided, clubId: club.id, rejectReason: '이유' }],
      ] as const) {
        await rejects(tx, constraint, (sp) => sp.update(clubApplications).set(change).where(eq(clubApplications.id, row.id)));
      }
      await tx.update(clubApplications).set({ status: 'APPROVED', ...decided, clubId: club.id }).where(eq(clubApplications.id, row.id));
      const { values: second } = await seedApplicant(tx, 'ca2b');
      const [other] = await tx.insert(clubApplications).values(second).returning();
      await rejects(tx, 'club_applications_club_id_key', (sp) =>
        sp.update(clubApplications).set({ status: 'APPROVED', ...decided, clubId: club.id }).where(eq(clubApplications.id, other.id)),
      );
    }));

  test('school emails are lowercase .ac.kr addresses and links are https', () =>
    inRollback(async (tx) => {
      const { values } = await seedApplicant(tx, 'ca3');
      for (const schoolEmail of ['ca3@gmail.com', 'CA3@khu.ac.kr', 'ca3@ac.kr', '@khu.ac.kr']) {
        await rejects(tx, 'club_applications_school_email_check', (sp) => sp.insert(clubApplications).values({ ...values, schoolEmail }));
      }
      await rejects(tx, 'club_applications_homepage_url_check', (sp) =>
        sp.insert(clubApplications).values({ ...values, homepageUrl: 'http://rapin.example.com' }),
      );
      await rejects(tx, 'club_applications_instagram_url_check', (sp) =>
        sp.insert(clubApplications).values({ ...values, instagramUrl: 'http://instagram.com/rapin' }),
      );
      // D51: an application filed before migration 0014 may lack one of the two.
      await tx.insert(clubApplications).values({ ...values, homepageUrl: null });
      for (const [constraint, link] of [
        ['clubs_homepage_url_check', { homepageUrl: 'http://rapin.example.com' }],
        ['clubs_instagram_url_check', { instagramUrl: 'http://instagram.com/rapin' }],
      ] as const) {
        await rejects(tx, constraint, (sp) => sp.insert(clubs).values({ genre: 'HIP_HOP', slug: 'ca3-club', name: 'Club', ...link }));
      }
      await rejects(tx, 'club_applications_slug_check', (sp) => sp.insert(clubApplications).values({ ...values, slug: 'Rap-In' }));
      await rejects(tx, 'club_applications_president_post_link_check', (sp) =>
        sp.insert(clubApplications).values({ ...values, presidentPostLink: 'http://instagram.com/p/rapin' }),
      );
    }));

  test('an application filed again points at an earlier application of the same account (R54)', () =>
    inRollback(async (tx) => {
      const { adminId, values } = await seedApplicant(tx, 'ca4');
      const { values: stranger } = await seedApplicant(tx, 'ca4b');
      const rejected = { status: 'REJECTED' as const, rejectReason: '확인할 수 없음', decidedByAccountId: adminId, decidedAt: sql`now()` };
      const [mine] = await tx.insert(clubApplications).values({ ...values, ...rejected }).returning();
      const [theirs] = await tx.insert(clubApplications).values({ ...stranger, ...rejected }).returning();
      await rejects(tx, 'club_applications_previous_application_id_fkey', (sp) =>
        sp.insert(clubApplications).values({ ...values, previousApplicationId: theirs.id }),
      );
      await rejects(tx, 'club_applications_previous_application_id_fkey', (sp) =>
        sp.insert(clubApplications).values({ ...values, previousApplicationId: randomUUID() }),
      );
      const [again] = await tx.insert(clubApplications).values({ ...values, previousApplicationId: mine.id }).returning();
      assert.equal(again.previousApplicationId, mine.id);
      // The earlier application stays while one filed from it points at it.
      await rejects(tx, 'club_applications_previous_application_id_fkey', (sp) =>
        sp.delete(clubApplications).where(eq(clubApplications.id, mine.id)),
      );
    }));
});

describe('ticket issuance', () => {
  test('one valid ticket per verified email per show (R28)', () =>
    inRollback(async (tx) => {
      const a = await seedShow(tx, 'a');
      const b = await seedShow(tx, 'b');
      const [first] = await tx.insert(tickets).values(generalTicket(a.showId, 'fan@example.com')).returning();

      await rejects(tx, 'tickets_show_id_verified_email_key', (sp) =>
        sp.insert(tickets).values(generalTicket(a.showId, 'fan@example.com')),
      );
      await rejects(tx, 'tickets_verified_email_check', (sp) =>
        sp.insert(tickets).values(generalTicket(a.showId, 'Fan@example.com')),
      );

      // Another show, or the same show after cancellation, may issue to the same email.
      await tx.insert(tickets).values(generalTicket(b.showId, 'fan@example.com'));
      await tx
        .update(tickets)
        .set({ status: 'CANCELED', canceledAt: sql`statement_timestamp()` })
        .where(eq(tickets.id, first.id));
      await tx.insert(tickets).values(generalTicket(a.showId, 'fan@example.com'));
    }));

  test('valid tickets never exceed the allocation (R23)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'a');
      const general = and(eq(ticketAllocations.showId, showId), eq(ticketAllocations.ticketType, 'GENERAL'));
      await tx.update(ticketAllocations).set({ allocation: 1 }).where(general);
      await tx
        .update(ticketAllocations)
        .set({ validCount: sql`${ticketAllocations.validCount} + 1` })
        .where(general);

      await rejects(tx, 'ticket_allocations_valid_count_allocation_check', (sp) =>
        sp
          .update(ticketAllocations)
          .set({ validCount: sql`${ticketAllocations.validCount} + 1` })
          .where(general),
      );
      await rejects(tx, 'ticket_allocations_valid_count_check', (sp) =>
        sp.update(ticketAllocations).set({ validCount: -1 }).where(general),
      );
    }));

  test('an invite link issues at most one ticket of its own type and show (R27)', () =>
    inRollback(async (tx) => {
      const a = await seedShow(tx, 'a');
      const [link] = await tx
        .insert(inviteLinks)
        .values({
          showId: a.showId,
          ticketType: 'GUEST_INVITE',
          token: token(),
          expiresAt: sql`now() + interval '7 days'`,
          createdByAccountId: a.leadId,
        })
        .returning();
      const guest = (verifiedEmail: string) => ({
        showId: a.showId,
        ticketType: 'GUEST_INVITE' as const,
        verifiedEmail,
        qrToken: token(),
        inviteLinkId: link.id,
      });

      await rejects(tx, 'tickets_invite_link_id_show_id_ticket_type_fkey', (sp) =>
        sp.insert(tickets).values({ ...guest('first@example.com'), ticketType: 'PERFORMER_INVITE' }),
      );
      await rejects(tx, 'tickets_ticket_type_invite_link_id_check', (sp) =>
        sp.insert(tickets).values({ ...generalTicket(a.showId, 'first@example.com'), inviteLinkId: link.id }),
      );

      await tx.insert(tickets).values(guest('first@example.com'));
      await rejects(tx, 'tickets_invite_link_id_key', (sp) => sp.insert(tickets).values(guest('second@example.com')));
    }));

  test('QR tokens are unique and walk-in tickets carry no email or QR (R28, R30)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'a');
      const [first] = await tx.insert(tickets).values(generalTicket(showId, 'first@example.com')).returning();

      await rejects(tx, 'tickets_qr_token_key', (sp) =>
        sp.insert(tickets).values({ ...generalTicket(showId, 'second@example.com'), qrToken: first.qrToken }),
      );
      await rejects(tx, 'tickets_ticket_type_verified_email_check', (sp) =>
        sp.insert(tickets).values({ showId, ticketType: 'GENERAL', qrToken: token() }),
      );
      await rejects(tx, 'tickets_ticket_type_verified_email_check', (sp) =>
        sp.insert(tickets).values({ showId, ticketType: 'WALK_IN', status: 'CHECKED_IN', verifiedEmail: 'x@example.com' }),
      );
      await tx.insert(tickets).values({ showId, ticketType: 'WALK_IN', status: 'CHECKED_IN' });
    }));

  test('a request key keeps one ticket per show (R31)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'a');
      const [ticket] = await tx.insert(tickets).values(generalTicket(showId, 'fan@example.com')).returning();
      await tx.insert(idempotencyKeys).values({ showId, key: 'request-1', ticketId: ticket.id });

      await rejects(tx, 'idempotency_keys_pkey', (sp) =>
        sp.insert(idempotencyKeys).values({ showId, key: 'request-1', ticketId: ticket.id }),
      );
    }));
});

describe('check-in', () => {
  test('a ticket has at most one check-in (R32)', () =>
    inRollback(async (tx) => {
      const { showId, leadId } = await seedShow(tx, 'a');
      const [ticket] = await tx.insert(tickets).values(generalTicket(showId, 'fan@example.com')).returning();
      const checkIn = { ticketId: ticket.id, showId, method: 'QR' as const, checkedInByAccountId: leadId };
      await tx.insert(checkIns).values(checkIn);

      await rejects(tx, 'check_ins_pkey', (sp) => sp.insert(checkIns).values({ ...checkIn, method: 'MANUAL' }));
    }));

  test('a check-in keeps the ticket in the show of the check-in (R33); there are no gates (D47)', () =>
    inRollback(async (tx) => {
      const a = await seedShow(tx, 'a');
      const b = await seedShow(tx, 'b');
      const [ticketB] = await tx.insert(tickets).values(generalTicket(b.showId, 'fan@example.com')).returning();

      await rejects(tx, 'check_ins_ticket_id_show_id_fkey', (sp) =>
        sp.insert(checkIns).values({ ticketId: ticketB.id, showId: a.showId, method: 'QR', checkedInByAccountId: a.leadId }),
      );
      await tx.insert(checkIns).values({ ticketId: ticketB.id, showId: b.showId, method: 'QR', checkedInByAccountId: b.leadId });
      const [{ gates }] = (await tx.execute(sql`select to_regclass('gates') as gates`)).rows as { gates: string | null }[];
      assert.equal(gates, null);
    }));
});

describe('show and live progress', () => {
  test('a show role needs membership in the club that runs the show (R4)', () =>
    inRollback(async (tx) => {
      const a = await seedShow(tx, 'a');
      const b = await seedShow(tx, 'b');
      await tx.insert(showParticipants).values({ showId: a.showId, accountId: a.leadId, clubId: a.clubId, role: 'LEAD' });

      await rejects(tx, 'show_participants_club_id_account_id_fkey', (sp) =>
        sp.insert(showParticipants).values({ showId: a.showId, accountId: b.leadId, clubId: a.clubId, role: 'STAFF' }),
      );
      await rejects(tx, 'show_participants_show_id_club_id_fkey', (sp) =>
        sp.insert(showParticipants).values({ showId: a.showId, accountId: b.leadId, clubId: b.clubId, role: 'STAFF' }),
      );
    }));

  test('a show has at most one lead; the lead may also be an artist (R3, D10)', () =>
    inRollback(async (tx) => {
      const a = await seedShow(tx, 'a');
      const b = await seedShow(tx, 'b');
      const [other] = await tx
        .insert(accounts)
        .values({ email: 'a-other@example.com', name: 'Other', passwordHash: 'not-a-real-hash' })
        .returning();
      await tx.insert(clubMembers).values({ clubId: a.clubId, accountId: other.id, role: 'MEMBER' });
      await tx.insert(showParticipants).values([
        { showId: a.showId, accountId: a.leadId, clubId: a.clubId, role: 'LEAD' },
        { showId: a.showId, accountId: a.leadId, clubId: a.clubId, role: 'ARTIST' },
        { showId: a.showId, accountId: other.id, clubId: a.clubId, role: 'STAFF' },
        { showId: a.showId, accountId: other.id, clubId: a.clubId, role: 'ARTIST' },
        { showId: b.showId, accountId: b.leadId, clubId: b.clubId, role: 'LEAD' },
      ]);

      await rejects(tx, 'show_participants_show_id_key', (sp) =>
        sp.insert(showParticipants).values({ showId: a.showId, accountId: other.id, clubId: a.clubId, role: 'LEAD' }),
      );
    }));

  test('a planned end comes after the start; the same instant is refused (R48)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'end');
      const startsAt = new Date('2027-03-14T10:00:00Z');
      await tx.update(shows).set({ startsAt, endsAt: new Date('2027-03-14T12:00:00Z') }).where(eq(shows.id, showId));
      for (const endsAt of [startsAt, new Date('2027-03-14T09:59:59Z')]) {
        await rejects(tx, 'shows_ends_at_check', (sp) => sp.update(shows).set({ endsAt }).where(eq(shows.id, showId)));
      }
      await rejects(tx, 'shows_ends_at_check', (sp) =>
        sp.update(shows).set({ startsAt: new Date('2027-03-14T12:00:00Z') }).where(eq(shows.id, showId)),
      );
      // Without a start there is nothing to compare, and an end may be cleared.
      await tx.update(shows).set({ startsAt: null }).where(eq(shows.id, showId));
      await tx.update(shows).set({ endsAt: null, startsAt }).where(eq(shows.id, showId));
    }));

  test('a show out of draft has every publish value of its own; a draft may lack any (R58)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'publish');
      const values = {
        startsAt: new Date('2027-03-14T10:00:00Z'),
        endsAt: new Date('2027-03-14T12:00:00Z'),
        venueName: '학생회관',
        description: '봄을 여는 무대',
        venueGuide: '정문에서 오른쪽',
        notice: '음식물 반입 금지',
      };
      const published = { status: 'PUBLISHED' as const, publishedAt: new Date('2027-03-01T00:00:00Z') };
      for (const field of Object.keys(values) as (keyof typeof values)[]) {
        await rejects(tx, 'shows_status_publish_requirements_check', (sp) =>
          sp.update(shows).set({ ...values, [field]: null, ...published }).where(eq(shows.id, showId)),
        );
      }
      await tx.update(shows).set({ ...values, ...published }).where(eq(shows.id, showId));
      await rejects(tx, 'shows_status_publish_requirements_check', (sp) =>
        sp.update(shows).set({ notice: null }).where(eq(shows.id, showId)),
      );
      // The booking is another table, so the check does not see it: the lock order and the services keep it.
      await tx.update(inventories).set({ capacity: 0, bookingOpensAt: null }).where(eq(inventories.showId, showId));
    }));

  test('a show photo position is one per show and above zero; another show may use it (R60)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'photos');
      const other = await seedShow(tx, 'photos-other');
      await tx.insert(showPhotos).values({ showId, objectKey: `shows/${showId}/photos/a.jpg`, position: 1 });
      await rejects(tx, 'show_photos_show_id_position_key', (sp) =>
        sp.insert(showPhotos).values({ showId, objectKey: `shows/${showId}/photos/b.jpg`, position: 1 }),
      );
      for (const position of [0, -1]) {
        await rejects(tx, 'show_photos_position_check', (sp) =>
          sp.insert(showPhotos).values({ showId, objectKey: `shows/${showId}/photos/c.jpg`, position }),
        );
      }
      await rejects(tx, 'show_photos_show_id_fkey', (sp) =>
        sp.insert(showPhotos).values({ showId: randomUUID(), objectKey: 'shows/none/photos/d.jpg', position: 1 }),
      );
      await tx.insert(showPhotos).values({ showId: other.showId, objectKey: `shows/${other.showId}/photos/a.jpg`, position: 1 });
    }));

  test('segment positions are unique at commit and one segment is live (R11, R12)', () =>
    inRollback(async (tx) => {
      const { showId } = await seedShow(tx, 'a');
      const [first, second] = await tx
        .insert(segments)
        .values([
          { showId, position: 1, title: 'Opening', expectedDuration: 600 },
          { showId, position: 2, title: 'Closing', expectedDuration: 600 },
        ])
        .returning();

      // Swapping positions overlaps for a moment; the deferred constraint checks the final state.
      await tx.update(segments).set({ position: 2 }).where(eq(segments.id, first.id));
      await tx.update(segments).set({ position: 1 }).where(eq(segments.id, second.id));
      await tx.execute(sql`SET CONSTRAINTS segments_show_id_position_key IMMEDIATE`);
      await tx.execute(sql`SET CONSTRAINTS segments_show_id_position_key DEFERRED`);

      await rejects(tx, 'segments_show_id_position_key', async (sp) => {
        await sp.update(segments).set({ position: 1 }).where(eq(segments.id, first.id));
        await sp.execute(sql`SET CONSTRAINTS segments_show_id_position_key IMMEDIATE`);
      });

      const live = { status: 'LIVE' as const, startedAt: sql`statement_timestamp()` };
      await tx.update(segments).set(live).where(eq(segments.id, first.id));
      await rejects(tx, 'segments_show_id_key', (sp) => sp.update(segments).set(live).where(eq(segments.id, second.id)));
    }));

  test('live logs reject update, delete and truncate (R18)', () =>
    inRollback(async (tx) => {
      const { showId, leadId } = await seedShow(tx, 'a');
      const [log] = await tx
        .insert(liveLogs)
        .values({
          showId,
          sequence: 1,
          kind: 'START',
          segmentId: randomUUID(),
          effectiveAt: sql`statement_timestamp()`,
          actorAccountId: leadId,
        })
        .returning();

      for (const [operation, run] of [
        ['UPDATE', (sp: Tx) => sp.update(liveLogs).set({ sequence: 2 }).where(eq(liveLogs.id, log.id))],
        ['DELETE', (sp: Tx) => sp.delete(liveLogs).where(eq(liveLogs.id, log.id))],
        ['TRUNCATE', (sp: Tx) => sp.execute(sql`TRUNCATE live_logs`)],
      ] as const) {
        await assert.rejects(
          tx.transaction(async (sp) => {
            await run(sp);
          }),
          (error) => {
            assert.equal(causeOf(error).message, `live_logs is append-only: ${operation} rejected`);
            return true;
          },
        );
      }

      await rejects(tx, 'live_logs_show_id_sequence_key', (sp) =>
        sp.insert(liveLogs).values({ showId, sequence: 1, kind: 'SKIP', segmentId: log.segmentId, actorAccountId: leadId }),
      );
    }));
});
