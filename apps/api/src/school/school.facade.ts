import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import {
  campusDisplayName,
  campusSearchLimit,
  compareCampuses,
  compareDepartmentNames,
  compareSchools,
  compareSearchResults,
  coveringDomains,
  emailDomainOf,
  emailDomainScope,
  searchWords,
  type Region,
} from './domain/school.js';
import { SchoolRepository, type CampusRow } from './school.repository.js';

export type { Region } from './domain/school.js';
export { departmentNameMax, isRegistrableEmailDomain, normalizeDepartmentName, normalizeEmailDomain, regions } from './domain/school.js';

// Campus in openapi.yaml: a campus with its school's name and the name screens show (D56).
export interface Campus {
  campusId: string;
  schoolId: string;
  schoolName: string;
  campusName: string | null;
  name: string;
  region: Region | null;
}

// Department in openapi.yaml: one entry of a campus's department list (R63).
export interface Department {
  name: string;
}

export interface SchoolSummary {
  schoolId: string;
  name: string;
  campusIds: string[];
  emailDomains: string[];
}

export interface SchoolDetail {
  schoolId: string;
  name: string;
  campuses: Campus[];
  emailDomains: { domain: string; campusId: string | null }[];
}

// The Campus response shape, shared by the studio and admin routes.
export function campusResponse(campus: Campus) {
  const { campusId, schoolId, schoolName, campusName, name, region } = campus;
  return { campusId, schoolId, schoolName, campusName, name, region };
}

const campusOf = (row: CampusRow): Campus => ({ ...row, name: campusDisplayName(row.schoolName, row.campusName) });

// What other contexts call for the school list (D56, ADR 0016). school sits at the bottom and calls no
// other context, so the STAGE admin check for UC-41 happens in club before these admin methods run.
// Each method joins the caller's transaction, or opens one.
@Injectable()
export class SchoolFacade {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(SchoolRepository) private readonly schools: SchoolRepository,
  ) {}

  // R61, UC-30 step 2: a verification code goes only to a listed school's domain or one under it.
  isListedSchoolEmail(email: string): Promise<boolean> {
    const domain = emailDomainOf(email);
    if (!domain) return Promise.resolve(false);
    return this.transactions.run(() => this.schools.hasAnyDomain(coveringDomains(domain)));
  }

  // R61: the campuses a school email with this domain may apply for, in Korean order.
  campusesForEmailDomain(emailDomain: string): Promise<Campus[]> {
    return this.transactions.run(async () => {
      const scope = emailDomainScope(await this.schools.domainsIn(coveringDomains(emailDomain)));
      const rows = await this.schools.campusesOfSchools([...scope.keys()]);
      return rows
        .filter((row) => {
          const narrowed = scope.get(row.schoolId);
          return narrowed === undefined || narrowed === row.campusId;
        })
        .map(campusOf)
        .sort(compareCampuses);
    });
  }

  // R61 when an application is filed: the campus exists and the verified school email fits it.
  campusForEmail(campusId: string, email: string): Promise<Campus> {
    return this.transactions.run(async () => {
      const [row] = await this.schools.campusesIn([campusId]);
      if (!row) throw new AppError('REFERENCE_NOT_FOUND', { field: 'campusId' });
      const domain = emailDomainOf(email);
      const fits = domain !== undefined && (await this.campusesForEmailDomain(domain)).some((campus) => campus.campusId === campusId);
      if (!fits) throw new AppError('SCHOOL_EMAIL_MISMATCH');
      return campusOf(row);
    });
  }

  // The campuses among the ids. Unknown ids are left out.
  campuses(campusIds: readonly string[]): Promise<Campus[]> {
    return this.transactions.run(async () => (await this.schools.campusesIn([...new Set(campusIds)])).map(campusOf));
  }

  allCampuses(): Promise<Campus[]> {
    return this.transactions.run(async () => (await this.schools.allCampuses()).map(campusOf).sort(compareCampuses));
  }

  // D36: the affiliation picker finds a campus by the words of its school and campus names.
  searchCampuses(query: string): Promise<Campus[]> {
    const words = searchWords(query);
    return this.transactions.run(async () =>
      (await this.schools.searchCampuses(words))
        .map(campusOf)
        .sort(compareSearchResults(words[0] ?? ''))
        .slice(0, campusSearchLimit),
    );
  }

  // R63: a campus's departments in Korean order. NOT_FOUND if there is no such campus.
  departments(campusId: string): Promise<Department[]> {
    return this.transactions.run(async () => {
      await this.requireCampus(campusId);
      return (await this.schools.departmentsOf(campusId)).sort(compareDepartmentNames).map((name) => ({ name }));
    });
  }

  // R51, R63: the campus and department an account chose as its affiliation (UC-01, UC-31). Throws
  // REFERENCE_NOT_FOUND naming school.campusId or school.department.
  affiliationCampus(campusId: string, department: string): Promise<Campus> {
    return this.transactions.run(async () => {
      const [row] = await this.schools.campusesIn([campusId]);
      if (!row) throw new AppError('REFERENCE_NOT_FOUND', { field: 'school.campusId' });
      if (!(await this.schools.hasDepartment(campusId, department))) {
        throw new AppError('REFERENCE_NOT_FOUND', { field: 'school.department' });
      }
      return campusOf(row);
    });
  }

  departmentCounts(campusIds: readonly string[]): Promise<Map<string, number>> {
    return this.transactions.run(() => this.schools.departmentCounts(campusIds));
  }

  // UC-41 from here on. The caller has checked the STAGE admin role.

  listSchools(q?: string): Promise<SchoolSummary[]> {
    return this.transactions.run(async () => {
      const found = (await this.schools.schools(q)).sort(compareSchools);
      const ids = found.map((school) => school.schoolId);
      const campuses = await this.schools.campusesOfSchools(ids);
      const domains = await this.schools.domainsOfSchools(ids);
      return found.map((school) => ({
        ...school,
        campusIds: campuses.filter((campus) => campus.schoolId === school.schoolId).map((campus) => campus.campusId),
        emailDomains: domains.filter((row) => row.schoolId === school.schoolId).map((row) => row.domain),
      }));
    });
  }

  school(schoolId: string): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      const school = await this.schools.school(schoolId);
      if (!school) throw new AppError('NOT_FOUND');
      const campuses = (await this.schools.campusesOfSchools([schoolId])).map(campusOf).sort(compareCampuses);
      const emailDomains = (await this.schools.domainsOfSchools([schoolId])).map(({ domain, campusId }) => ({ domain, campusId }));
      return { ...school, campuses, emailDomains };
    });
  }

  // A school starts with one unnamed campus and one mail domain (S183).
  createSchool(name: string, emailDomain: string): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      const school = await this.schools.insertSchool(name);
      if (!school) throw new AppError('ALREADY_EXISTS', { field: 'name' });
      await this.schools.insertCampus(school.schoolId, null, null);
      await this.schools.putDomain(school.schoolId, emailDomain, null);
      return this.school(school.schoolId);
    });
  }

  renameSchool(schoolId: string, name: string): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      const renamed = await this.schools.renameSchool(schoolId, name);
      if (renamed === 'taken') throw new AppError('ALREADY_EXISTS', { field: 'name' });
      if (!renamed) throw new AppError('NOT_FOUND');
      return this.school(schoolId);
    });
  }

  addCampus(schoolId: string, campusName: string, region: Region | null): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      if (!(await this.schools.school(schoolId))) throw new AppError('NOT_FOUND');
      if (!(await this.schools.insertCampus(schoolId, campusName, region))) {
        throw new AppError('ALREADY_EXISTS', { field: 'campusName' });
      }
      return this.school(schoolId);
    });
  }

  updateCampus(
    schoolId: string,
    campusId: string,
    changes: { campusName?: string | null; region?: Region | null },
  ): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      const updated = await this.schools.updateCampus(schoolId, campusId, changes);
      if (updated === 'taken') throw new AppError('ALREADY_EXISTS', { field: 'campusName' });
      if (!updated) throw new AppError('NOT_FOUND');
      return this.school(schoolId);
    });
  }

  putEmailDomain(schoolId: string, domain: string, campusId: string | null): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      if (!(await this.schools.school(schoolId))) throw new AppError('NOT_FOUND');
      if (campusId !== null) {
        const [campus] = await this.schools.campusesIn([campusId]);
        if (campus?.schoolId !== schoolId) throw new AppError('REFERENCE_NOT_FOUND', { field: 'campusId' });
      }
      await this.schools.putDomain(schoolId, domain, campusId);
      return this.school(schoolId);
    });
  }

  deleteEmailDomain(schoolId: string, domain: string): Promise<SchoolDetail> {
    return this.transactions.run(async () => {
      if (!(await this.schools.deleteDomain(schoolId, domain))) throw new AppError('NOT_FOUND');
      return this.school(schoolId);
    });
  }

  // R63: names arrive normalized (normalizeDepartmentName). Campuses are never deleted, so the campus
  // read here is still there when the row goes in.
  addDepartment(campusId: string, name: string): Promise<Department> {
    return this.transactions.run(async () => {
      await this.requireCampus(campusId);
      if (!(await this.schools.insertDepartment(campusId, name))) throw new AppError('ALREADY_EXISTS', { field: 'name' });
      return { name };
    });
  }

  renameDepartment(campusId: string, from: string, to: string): Promise<Department> {
    return this.transactions.run(async () => {
      const renamed = await this.schools.renameDepartment(campusId, from, to);
      if (renamed === 'taken') throw new AppError('ALREADY_EXISTS', { field: 'name' });
      if (!renamed) throw new AppError('NOT_FOUND');
      return { name: to };
    });
  }

  deleteDepartment(campusId: string, name: string): Promise<void> {
    return this.transactions.run(async () => {
      const deleted = await this.schools.deleteDepartment(campusId, name);
      if (deleted === 'in-use') throw new AppError('DEPARTMENT_IN_USE');
      if (!deleted) throw new AppError('NOT_FOUND');
    });
  }

  private async requireCampus(campusId: string): Promise<void> {
    if ((await this.schools.campusesIn([campusId])).length === 0) throw new AppError('NOT_FOUND');
  }
}
