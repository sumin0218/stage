import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ClubModule } from '../club/club.module.js';
import { MeService } from './me.service.js';
import { ShowRepository } from './show.repository.js';
import { ShowStudioController } from './studio.controller.js';

@Module({
  imports: [AuthModule, ClubModule],
  controllers: [ShowStudioController],
  providers: [ShowRepository, MeService],
})
export class ShowModule {}
