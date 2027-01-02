import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/validation.js';
import { TransactionService } from '../database/transaction.service.js';
import {
  campusResponse,
  departmentNameMax,
  isRegistrableEmailDomain,
  normalizeDepartmentName,
  normalizeEmailDomain,
  regions,
  SchoolFacade,
  type SchoolDetail,
} from '../school/school.facade.js';
import { ClubRepository } from './club.repository.js';
import { StageAdminGuard } from './stage-admin.guard.js';

const schoolName = z.string().trim().min(1).max(60);
const campusName = z.string().trim().min(1).max(40);
const region = z.enum(regions);
// khu.ac.kr, not https://… or an address. A bare ac.kr would let every school's mail through.
const emailDomain = z
  .string()
  .max(253)
  .transform(normalizeEmailDomain)
  .refine(isRegistrableEmailDomain, { message: 'khu.ac.kr처럼 학교 메일의 @ 뒤를 적어 주세요.' });
const listQuery = z.object({ q: z.string().trim().max(60).optional() });
const schoolCreateRequest = z.object({ name: schoolName, emailDomain });
const schoolUpdateRequest = z.object({ name: schoolName });
const campusCreateRequest = z.object({ campusName, region: region.nullable().optional() });
// Only the fields sent change (CampusUpdateRequest, minProperties 1). campusName null makes the campus
// the school's unnamed one (R62).
const campusUpdateRequest = z
  .object({ campusName: campusName.nullable().optional(), region: region.nullable().optional() })
  .refine((body) => body.campusName !== undefined || body.region !== undefined, { message: '바꿀 필드를 하나 이상 보내 주세요.' });
const emailDomainRequest = z.object({ campusId: z.uuid().nullable() });
// R63: runs of spaces become one and the ends are trimmed before the length check.
const departmentName = z.string().transform(normalizeDepartmentName).pipe(z.string().min(1).max(departmentNameMax));
const departmentRequest = z.object({ name: departmentName });
const departmentParam = new ZodPipe(departmentName);
const uuid = new ZodPipe(z.uuid());
const domainParam = new ZodPipe(emailDomain);

// UC-41: the STAGE admin school routes. school is the bottom context and cannot check the STAGE admin
// role, so club takes these routes behind StageAdminGuard and hands them to the school facade
// (docs/architecture/contexts.md, 경계를 정한 곳 9). Club counts come from club's own table.
@Controller('admin')
@UseGuards(StageAdminGuard)
export class SchoolAdminController {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(SchoolFacade) private readonly schools: SchoolFacade,
    @Inject(ClubRepository) private readonly clubs: ClubRepository,
  ) {}

  @Get('schools')
  listSchools(@Query(new ZodPipe(listQuery)) query: z.output<typeof listQuery>) {
    return this.transactions.run(async () => {
      const schools = await this.schools.listSchools(query.q || undefined);
      const counts = await this.clubs.countsByCampus(schools.flatMap((school) => school.campusIds));
      return schools.map(({ schoolId, name, campusIds, emailDomains }) => ({
        schoolId,
        name,
        campusCount: campusIds.length,
        clubCount: campusIds.reduce((sum, campusId) => sum + (counts.get(campusId) ?? 0), 0),
        emailDomains,
      }));
    });
  }

  @Post('schools')
  createSchool(@Body(new ZodPipe(schoolCreateRequest)) body: z.output<typeof schoolCreateRequest>) {
    return this.detail(() => this.schools.createSchool(body.name, body.emailDomain));
  }

  @Get('schools/:schoolId')
  getSchool(@Param('schoolId', uuid) schoolId: string) {
    return this.detail(() => this.schools.school(schoolId));
  }

  @Patch('schools/:schoolId')
  updateSchool(@Param('schoolId', uuid) schoolId: string, @Body(new ZodPipe(schoolUpdateRequest)) body: z.output<typeof schoolUpdateRequest>) {
    return this.detail(() => this.schools.renameSchool(schoolId, body.name));
  }

  @Post('schools/:schoolId/campuses')
  createCampus(@Param('schoolId', uuid) schoolId: string, @Body(new ZodPipe(campusCreateRequest)) body: z.output<typeof campusCreateRequest>) {
    return this.detail(() => this.schools.addCampus(schoolId, body.campusName, body.region ?? null));
  }

  @Patch('schools/:schoolId/campuses/:campusId')
  updateCampus(
    @Param('schoolId', uuid) schoolId: string,
    @Param('campusId', uuid) campusId: string,
    @Body(new ZodPipe(campusUpdateRequest)) body: z.output<typeof campusUpdateRequest>,
  ) {
    return this.detail(() => this.schools.updateCampus(schoolId, campusId, body));
  }

  @Put('schools/:schoolId/email-domains/:emailDomain')
  @HttpCode(200)
  putSchoolEmailDomain(
    @Param('schoolId', uuid) schoolId: string,
    @Param('emailDomain', domainParam) domain: string,
    @Body(new ZodPipe(emailDomainRequest)) body: z.output<typeof emailDomainRequest>,
  ) {
    return this.detail(() => this.schools.putEmailDomain(schoolId, domain, body.campusId));
  }

  @Delete('schools/:schoolId/email-domains/:emailDomain')
  deleteSchoolEmailDomain(@Param('schoolId', uuid) schoolId: string, @Param('emailDomain', domainParam) domain: string) {
    return this.detail(() => this.schools.deleteEmailDomain(schoolId, domain));
  }

  @Get('campuses')
  async listAllCampuses() {
    return (await this.schools.allCampuses()).map(campusResponse);
  }

  // UC-41 step 5: the department list of a campus (R63). The list itself is read through
  // GET /studio/campuses/{campusId}/departments, which any account may call.
  @Post('campuses/:campusId/departments')
  createDepartment(@Param('campusId', uuid) campusId: string, @Body(new ZodPipe(departmentRequest)) body: z.output<typeof departmentRequest>) {
    return this.schools.addDepartment(campusId, body.name);
  }

  @Patch('campuses/:campusId/departments/:departmentName')
  renameDepartment(
    @Param('campusId', uuid) campusId: string,
    @Param('departmentName', departmentParam) name: string,
    @Body(new ZodPipe(departmentRequest)) body: z.output<typeof departmentRequest>,
  ) {
    return this.schools.renameDepartment(campusId, name, body.name);
  }

  @Delete('campuses/:campusId/departments/:departmentName')
  @HttpCode(204)
  async deleteDepartment(@Param('campusId', uuid) campusId: string, @Param('departmentName', departmentParam) name: string) {
    await this.schools.deleteDepartment(campusId, name);
  }

  // AdminSchoolDetail: the school with each campus's club and department counts.
  private detail(work: () => Promise<SchoolDetail>) {
    return this.transactions.run(async () => {
      const school = await work();
      const campusIds = school.campuses.map((campus) => campus.campusId);
      const counts = await this.clubs.countsByCampus(campusIds);
      const departments = await this.schools.departmentCounts(campusIds);
      return {
        schoolId: school.schoolId,
        name: school.name,
        campuses: school.campuses.map(({ campusId, campusName, name, region }) => ({
          campusId,
          campusName,
          name,
          region,
          clubCount: counts.get(campusId) ?? 0,
          departmentCount: departments.get(campusId) ?? 0,
        })),
        emailDomains: school.emailDomains,
      };
    });
  }
}
