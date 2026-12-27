import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, type ClubRole, type ShowRole } from '../auth/auth.facade.js';
import { ClubFacade } from '../club/club.facade.js';
import type { SignedInAccount } from '../common/current-account.js';
import { TransactionService } from '../database/transaction.service.js';
import { compareByName, compareMyShows } from './domain/my-shows.js';
import type { TicketingModeName } from './domain/show-update.js';
import { ShowRepository, type ShowStatus } from './show.repository.js';

export interface Me {
  account: { accountId: string; email: string; name: string };
  clubs: { clubId: string; slug: string; name: string; role: ClubRole }[];
  shows: {
    showId: string;
    clubId: string;
    clubSlug: string;
    slug: string;
    name: string;
    status: ShowStatus;
    startsAt: Date | null;
    ticketingMode: TicketingModeName;
    venueName: string | null;
    roles: ShowRole[];
  }[];
}

// GET /studio/me (UC-01 step 2). show answers it because it is the one context that may call both
// auth and club (docs/architecture/contexts.md, 유스케이스 배정). Only shows where the account holds
// a role are listed.
@Injectable()
export class MeService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
  ) {}

  of(account: SignedInAccount): Promise<Me> {
    return this.transactions.run(async () => {
      const memberships = await this.auth.membershipsOf(account.accountId);
      const clubIds = new Set([
        ...memberships.clubs.map((club) => club.clubId),
        ...memberships.shows.map((show) => show.clubId),
      ]);
      const clubs = new Map((await this.clubs.summaries([...clubIds])).map((club) => [club.clubId, club]));
      const shows = new Map(
        (await this.shows.summaries(memberships.shows.map((show) => show.showId))).map((show) => [show.showId, show]),
      );

      const myClubs = memberships.clubs.flatMap(({ clubId, role }) => {
        const club = clubs.get(clubId);
        return club ? [{ ...club, role }] : [];
      });
      const myShows = memberships.shows.flatMap(({ showId, roles }) => {
        const show = shows.get(showId);
        const club = show && clubs.get(show.clubId);
        return show && club ? [{ ...show, clubSlug: club.slug, roles }] : [];
      });
      const { accountId, email, name } = account;
      return {
        account: { accountId, email, name },
        clubs: myClubs.sort(compareByName),
        shows: myShows.sort(compareMyShows),
      };
    });
  }
}
