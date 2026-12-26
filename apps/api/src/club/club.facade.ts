import { Inject, Injectable } from '@nestjs/common';
import { ClubRepository, type ClubSummary } from './club.repository.js';

export type { ClubSummary } from './club.repository.js';

// What other contexts call on club.
@Injectable()
export class ClubFacade {
  constructor(@Inject(ClubRepository) private readonly clubs: ClubRepository) {}

  // Names and slugs of the given clubs. Unknown ids are left out.
  summaries(clubIds: readonly string[]): Promise<ClubSummary[]> {
    return this.clubs.summaries(clubIds);
  }
}
