import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { AllowAnonymous } from '../common/current-account.js';
import { ZodPipe } from '../common/validation.js';
import { isEmailDomain, normalizeEmailDomain } from './domain/school.js';
import { campusResponse, SchoolFacade } from './school.facade.js';

// One of the two: the part after @ of a verified school email, never the whole address (R61), or the
// words the affiliation picker searches by (D36).
const campusQuery = z
  .object({
    emailDomain: z
      .string()
      .max(253)
      .transform(normalizeEmailDomain)
      .refine(isEmailDomain, { message: '메일 주소의 @ 뒤를 적어 주세요.' })
      .optional(),
    query: z.string().trim().min(1).max(60).optional(),
  })
  .refine((query) => (query.emailDomain === undefined) !== (query.query === undefined), {
    message: 'emailDomain과 query 가운데 하나만 보내 주세요.',
  });

// UC-30 step 3: the application form lists the campuses the verified school email fits. UC-01 and
// UC-31: the affiliation picker finds a campus by name and lists its departments (#155). No session is
// needed: sign-up picks the affiliation before the account exists, and the lists are public data
// (docs/adr/0018-phone-verification.md).
@Controller('studio/campuses')
export class SchoolStudioController {
  constructor(@Inject(SchoolFacade) private readonly schools: SchoolFacade) {}

  @Get()
  @AllowAnonymous()
  async listCampuses(@Query(new ZodPipe(campusQuery)) query: z.output<typeof campusQuery>) {
    const found =
      query.emailDomain !== undefined
        ? await this.schools.campusesForEmailDomain(query.emailDomain)
        : await this.schools.searchCampuses(query.query!);
    return found.map(campusResponse);
  }

  @Get(':campusId/departments')
  @AllowAnonymous()
  listDepartments(@Param('campusId', new ZodPipe(z.uuid())) campusId: string) {
    return this.schools.departments(campusId);
  }
}
