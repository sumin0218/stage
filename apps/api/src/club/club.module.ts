import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ClubFacade } from './club.facade.js';
import { ClubRepository } from './club.repository.js';
import { ClubService } from './club.service.js';
import { ClubStudioController } from './studio.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [ClubStudioController],
  providers: [ClubRepository, ClubService, ClubFacade],
  exports: [ClubFacade],
})
export class ClubModule {}
