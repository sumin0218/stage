import { Controller, Get, Inject } from '@nestjs/common';
import { CurrentAccount, type SignedInAccount } from '../common/current-account.js';
import { MeService } from './me.service.js';

@Controller('studio')
export class ShowStudioController {
  constructor(@Inject(MeService) private readonly me: MeService) {}

  @Get('me')
  async getMe(@CurrentAccount() account: SignedInAccount) {
    const me = await this.me.of(account);
    return {
      ...me,
      shows: me.shows.map((show) => ({ ...show, startsAt: show.startsAt?.toISOString() ?? null })),
    };
  }
}
