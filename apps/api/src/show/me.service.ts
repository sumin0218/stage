import { Inject, Injectable } from '@nestjs/common';
import { AuthFacade, isOfficer, withLineupRole, withOfficerStaff, type ClubRole, type ShowRole } from '../auth/auth.facade.js';
import { ClubFacade, type ClubGenre } from '../club/club.facade.js';
import type { SignedInAccount } from '../common/current-account.js';
import { TransactionService } from '../database/transaction.service.js';
import { compareByName, compareMyShows } from './domain/my-shows.js';
import { showPhase, type ShowPhaseName } from './domain/show-phase.js';
import type { TicketingModeName } from './domain/show-update.js';
import { ShowAccessService } from './show-access.service.js';
import { ShowRepository, type ShowStatus } from './show.repository.js';

export interface Me {
  // photoKey is turned into a signed address by the controller.
  account: { accountId: string; email: string; name: string; photoKey: string | null };
  isStageAdmin: boolean;
  // 보완 필요: STUDIO sends the account to profile setup (docs/adr/0018-phone-verification.md).
  needsProfileSetup: boolean;
  clubs: { clubId: string; slug: string; name: string; genre: ClubGenre; role: ClubRole }[];
  shows: {
    showId: string;
    clubId: string;
    clubSlug: string;
    slug: string;
    name: string;
    status: ShowStatus;
    startsAt: Date | null;
    endsAt: Date | null;
    phase: ShowPhaseName | null;
    ticketingMode: TicketingModeName;
    venueName: string | null;
    accentColor: string | null;
    roles: ShowRole[];
  }[];
}

// GET /studio/me (UC-01 step 2). show answers it because it is the one context that may call both
// auth and club (docs/architecture/contexts.md, 유스케이스 배정). Shows where the account holds a
// show role are listed with those roles. An officer is staff in every show of its club (D48, R55), so
// those shows are listed with the staff role at least. A show whose lineup holds the account's linked
// artist profile has the artist role (decision 18).
@Injectable()
export class MeService {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(AuthFacade) private readonly auth: AuthFacade,
    @Inject(ClubFacade) private readonly clubs: ClubFacade,
    @Inject(ShowRepository) private readonly shows: ShowRepository,
    @Inject(ShowAccessService) private readonly access: ShowAccessService,
  ) {}

  of(account: SignedInAccount): Promise<Me> {
    return this.transactions.run(async () => {
      const now = new Date();
      const [memberships, isStageAdmin, lineupShows] = await Promise.all([
        this.auth.membershipsOf(account.accountId),
        this.auth.isStageAdmin(account.accountId),
        this.access.lineupShowsOf(account.accountId),
      ]);
      const needsProfileSetup = await this.auth.needsProfileSetup(account.accountId);
      const officerClubIds = memberships.clubs.filter((club) => isOfficer(club.role)).map((club) => club.clubId);
      const rolesByShow = new Map<string, ShowRole[]>(memberships.shows.map((show) => [show.showId, show.roles]));
      for (const showId of lineupShows) rolesByShow.set(showId, withLineupRole(rolesByShow.get(showId) ?? [], true));
      for (const showId of await this.shows.idsInClubs(officerClubIds)) {
        if (!rolesByShow.has(showId)) rolesByShow.set(showId, []);
      }
      const shows = await this.shows.summaries([...rolesByShow.keys()]);
      const clubIds = new Set([...memberships.clubs.map((club) => club.clubId), ...shows.map((show) => show.clubId)]);
      const clubs = new Map((await this.clubs.summaries([...clubIds])).map((club) => [club.clubId, club]));

      const clubRoles = new Map(memberships.clubs.map((club) => [club.clubId, club.role]));
      const myClubs = memberships.clubs.flatMap(({ clubId, role }) => {
        const club = clubs.get(clubId);
        return club ? [{ ...club, role }] : [];
      });
      const myShows = shows.flatMap((show) => {
        const club = clubs.get(show.clubId);
        if (!club) return [];
        const phase = showPhase(show, now);
        const roles = withOfficerStaff(rolesByShow.get(show.showId) ?? [], clubRoles.get(show.clubId));
        return [{ ...show, clubSlug: club.slug, phase, roles }];
      });
      const { accountId, email, name, photoKey } = account;
      return {
        account: { accountId, email, name, photoKey },
        isStageAdmin,
        needsProfileSetup,
        clubs: myClubs.sort(compareByName),
        shows: myShows.sort(compareMyShows),
      };
    });
  }
}
