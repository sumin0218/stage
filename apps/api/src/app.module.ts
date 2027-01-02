import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ClubModule } from './club/club.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { NotificationModule } from './notification/notification.module.js';
import { SmsModule } from './notification/sms.module.js';
import { SchoolModule } from './school/school.module.js';
import { ShowModule } from './show/show.module.js';
import { StatsModule } from './stats/stats.module.js';
import { StorageModule } from './storage/storage.module.js';
import { TicketingModule } from './ticketing/ticketing.module.js';

// Every module but image storage and the text sender. Database tests import these with in-memory ones.
export const appModules = [DatabaseModule, NotificationModule, SchoolModule, AuthModule, ClubModule, ShowModule, TicketingModule, StatsModule];

@Module({
  imports: [...appModules, StorageModule, SmsModule],
  controllers: [HealthController],
})
export class AppModule {}
