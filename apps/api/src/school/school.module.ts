import { Module } from '@nestjs/common';
import { SchoolFacade } from './school.facade.js';
import { SchoolRepository } from './school.repository.js';
import { SchoolStudioController } from './studio.controller.js';

// The school list (D56, ADR 0016). It imports no other context. The admin routes for it live in
// club, which checks the STAGE admin role (docs/architecture/contexts.md, 경계를 정한 곳 9).
@Module({
  controllers: [SchoolStudioController],
  providers: [SchoolRepository, SchoolFacade],
  exports: [SchoolFacade],
})
export class SchoolModule {}
