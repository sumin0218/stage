import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ClubModule } from './club/club.module.js';
import { CommitEventsModule } from './common/commit-events.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { NotificationModule } from './notification/notification.module.js';
import { ShowModule } from './show/show.module.js';
import { StatsModule } from './stats/stats.module.js';

@Module({
  imports: [DatabaseModule, CommitEventsModule, NotificationModule, AuthModule, ClubModule, ShowModule, StatsModule],
  controllers: [HealthController],
})
export class AppModule {}
