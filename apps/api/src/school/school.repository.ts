import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { TransactionService } from '../database/transaction.service.js';
import { uniqueViolation, violation } from '../database/constraint.js';
import type { EmailDomainRow, Region } from './domain/school.js';
import { campuses, schoolEmailDomains, schools } from './school.schema.js';

export interface SchoolRow {
  schoolId: string;
  name: string;
}

export interface CampusRow {
  campusId: string;
  schoolId: string;
  schoolName: string;
  campusName: string | null;
  region: Region | null;
}

const campusColumns = {
  campusId: campuses.id,
  schoolId: campuses.schoolId,
  schoolName: schools.name,
  campusName: campuses.name,
  region: sql<Region | null>`${campuses.region}`,
};

const domainColumns = {
  schoolId: schoolEmailDomains.schoolId,
  domain: schoolEmailDomains.domain,
  campusId: schoolEmailDomains.campusId,
};

// The school context's tables only (docs/architecture/contexts.md, 호출 규칙). Sorting is left to
// the callers, which use the Korean order in domain/school.ts.
@Injectable()
export class SchoolRepository {
  constructor(@Inject(TransactionService) private readonly transactions: TransactionService) {}

  private campusQuery() {
    return this.transactions.executor().select(campusColumns).from(campuses).innerJoin(schools, eq(schools.id, campuses.schoolId));
  }

  // R61: the registered rows among the given domains, across every school.
  domainsIn(domains: readonly string[]): Promise<EmailDomainRow[]> {
    if (domains.length === 0) return Promise.resolve([]);
    return this.transactions.executor().select(domainColumns).from(schoolEmailDomains).where(inArray(schoolEmailDomains.domain, [...domains]));
  }

  async hasAnyDomain(domains: readonly string[]): Promise<boolean> {
    if (domains.length === 0) return false;
    const rows = await this.transactions
      .executor()
      .select({ schoolId: schoolEmailDomains.schoolId })
      .from(schoolEmailDomains)
      .where(inArray(schoolEmailDomains.domain, [...domains]))
      .limit(1);
    return rows.length > 0;
  }

  campusesOfSchools(schoolIds: readonly string[]): Promise<CampusRow[]> {
    if (schoolIds.length === 0) return Promise.resolve([]);
    return this.campusQuery().where(inArray(campuses.schoolId, [...schoolIds]));
  }

  campusesIn(campusIds: readonly string[]): Promise<CampusRow[]> {
    if (campusIds.length === 0) return Promise.resolve([]);
    return this.campusQuery().where(inArray(campuses.id, [...campusIds]));
  }

  allCampuses(): Promise<CampusRow[]> {
    return this.campusQuery();
  }

  // q matches any part of the name, case ignored. strpos keeps % and _ in q as plain characters.
  schools(q?: string): Promise<SchoolRow[]> {
    const query = this.transactions.executor().select({ schoolId: schools.id, name: schools.name }).from(schools);
    return q ? query.where(sql`strpos(lower(${schools.name}), lower(${q})) > 0`) : query;
  }

  async school(schoolId: string): Promise<SchoolRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .select({ schoolId: schools.id, name: schools.name })
      .from(schools)
      .where(eq(schools.id, schoolId));
    return row;
  }

  domainsOfSchools(schoolIds: readonly string[]): Promise<EmailDomainRow[]> {
    if (schoolIds.length === 0) return Promise.resolve([]);
    return this.transactions
      .executor()
      .select(domainColumns)
      .from(schoolEmailDomains)
      .where(inArray(schoolEmailDomains.schoolId, [...schoolIds]))
      .orderBy(schoolEmailDomains.domain);
  }

  // Returns nothing if schools_name_key already holds the name (R62).
  async insertSchool(name: string): Promise<SchoolRow | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(schools)
      .values({ name })
      .onConflictDoNothing({ target: schools.name })
      .returning({ schoolId: schools.id, name: schools.name });
    return row;
  }

  // 'taken' if another school has the name (R62), undefined if the school is not there.
  async renameSchool(schoolId: string, name: string): Promise<SchoolRow | 'taken' | undefined> {
    return this.unlessTaken('schools_name_key', async () => {
      const [row] = await this.transactions
        .executor()
        .update(schools)
        .set({ name })
        .where(eq(schools.id, schoolId))
        .returning({ schoolId: schools.id, name: schools.name });
      return row;
    });
  }

  // Returns nothing if the school already has a campus of that name, or an unnamed one (R62).
  async insertCampus(schoolId: string, campusName: string | null, region: Region | null): Promise<string | undefined> {
    const [row] = await this.transactions
      .executor()
      .insert(campuses)
      .values({ schoolId, name: campusName, region })
      .onConflictDoNothing({ target: [campuses.schoolId, campuses.name] })
      .returning({ campusId: campuses.id });
    return row?.campusId;
  }

  async updateCampus(
    schoolId: string,
    campusId: string,
    changes: { campusName?: string | null; region?: Region | null },
  ): Promise<string | 'taken' | undefined> {
    const set = {
      ...(changes.campusName !== undefined ? { name: changes.campusName } : {}),
      ...(changes.region !== undefined ? { region: changes.region } : {}),
    };
    return this.unlessTaken('campuses_school_id_name_key', async () => {
      const [row] = await this.transactions
        .executor()
        .update(campuses)
        .set(set)
        .where(and(eq(campuses.id, campusId), eq(campuses.schoolId, schoolId)))
        .returning({ campusId: campuses.id });
      return row?.campusId;
    });
  }

  // Adds the domain to the school, or sets the campus it is narrowed to. The composite foreign key
  // refuses a campus of another school (R62); the caller checks that first.
  async putDomain(schoolId: string, domain: string, campusId: string | null): Promise<void> {
    await this.transactions
      .executor()
      .insert(schoolEmailDomains)
      .values({ schoolId, domain, campusId })
      .onConflictDoUpdate({ target: [schoolEmailDomains.schoolId, schoolEmailDomains.domain], set: { campusId } });
  }

  async deleteDomain(schoolId: string, domain: string): Promise<boolean> {
    const rows = await this.transactions
      .executor()
      .delete(schoolEmailDomains)
      .where(and(eq(schoolEmailDomains.schoolId, schoolId), eq(schoolEmailDomains.domain, domain)))
      .returning({ domain: schoolEmailDomains.domain });
    return rows.length > 0;
  }

  // An UPDATE that breaks the named UNIQUE constraint answers 'taken'. It runs in a savepoint so the
  // request's transaction can still answer with a problem.
  private async unlessTaken<T>(constraint: string, work: () => Promise<T>): Promise<T | 'taken'> {
    try {
      return await this.transactions.savepoint(work);
    } catch (error) {
      const broken = violation(error);
      if (broken?.code === uniqueViolation && broken.constraint === constraint) return 'taken';
      throw error;
    }
  }
}
