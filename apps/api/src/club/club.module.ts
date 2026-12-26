import { Module } from '@nestjs/common';
import { ClubFacade } from './club.facade.js';
import { ClubRepository } from './club.repository.js';

@Module({
  providers: [ClubRepository, ClubFacade],
  exports: [ClubFacade],
})
export class ClubModule {}
