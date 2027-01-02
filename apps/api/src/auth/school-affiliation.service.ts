import { Inject, Injectable } from '@nestjs/common';
import { SchoolFacade } from '../school/school.facade.js';
import type { StoredAffiliation } from './account.repository.js';

// SchoolAffiliation in openapi.yaml: the stored affiliation with the names the campus search shows.
export interface SchoolAffiliation extends StoredAffiliation {
  schoolName: string;
  campusName: string | null;
  name: string;
}

export type WithSchool<T extends { school: StoredAffiliation | null }> = Omit<T, 'school'> & { school: SchoolAffiliation | null };

// SchoolAffiliation, field by field.
export function schoolAffiliationResponse(school: SchoolAffiliation | null) {
  if (!school) return null;
  const { campusId, schoolName, campusName, name, department, admissionYear } = school;
  return { campusId, schoolName, campusName, name, department, admissionYear };
}

// Puts the campus names on stored affiliations with one campus query for the lot. The caller decides
// who reads them: the account itself, or members of the same club (R51).
@Injectable()
export class SchoolAffiliationService {
  constructor(@Inject(SchoolFacade) private readonly schools: SchoolFacade) {}

  async named<T extends { school: StoredAffiliation | null }>(rows: readonly T[]): Promise<WithSchool<T>[]> {
    const ids = rows.flatMap(({ school }) => (school ? [school.campusId] : []));
    const campuses = new Map((ids.length > 0 ? await this.schools.campuses(ids) : []).map((campus) => [campus.campusId, campus]));
    return rows.map((row) => {
      // The foreign keys keep the campus there while an account points at it.
      const campus = row.school ? campuses.get(row.school.campusId) : undefined;
      const school =
        row.school && campus ? { ...row.school, schoolName: campus.schoolName, campusName: campus.campusName, name: campus.name } : null;
      return { ...row, school };
    });
  }
}
