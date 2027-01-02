import { Controller, Get, Inject, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/validation.js';
import { isEmailDomain, normalizeEmailDomain } from './domain/school.js';
import { campusResponse, SchoolFacade } from './school.facade.js';

// The part after @ only, never the whole address (R61).
const campusQuery = z.object({
  emailDomain: z
    .string()
    .max(253)
    .transform(normalizeEmailDomain)
    .refine(isEmailDomain, { message: '메일 주소의 @ 뒤를 적어 주세요.' }),
});

// UC-30 step 3: the application form lists the campuses the verified school email fits. Any signed-in
// account may ask; the list is public data.
@Controller('studio/campuses')
export class SchoolStudioController {
  constructor(@Inject(SchoolFacade) private readonly schools: SchoolFacade) {}

  @Get()
  async listCampusesForEmailDomain(@Query(new ZodPipe(campusQuery)) query: z.output<typeof campusQuery>) {
    return (await this.schools.campusesForEmailDomain(query.emailDomain)).map(campusResponse);
  }
}
