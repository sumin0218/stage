import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ClubModule } from './club/club.module.js';
import { CommitEventsModule } from './common/commit-events.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { NotificationModule } from './notification/notification.module.js';
import { ShowModule } from './show/show.module.js';
import { StatsModule } from './stats/stats.module.js';
import { StorageModule } from './storage/storage.module.js';
import { TicketingModule } from './ticketing/ticketing.module.js';

// Every module but image storage. Database tests import these with an in-memory storage module.
export const appModules = [DatabaseModule, CommitEventsModule, NotificationModule, AuthModule, ClubModule, ShowModule, TicketingModule, StatsModule];

@Module({
  imports: [...appModules, StorageModule],
  controllers: [HealthController],
})
export class AppModule {}
