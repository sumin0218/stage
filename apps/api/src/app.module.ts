import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { NotificationModule } from './notification/notification.module.js';

@Module({
  imports: [DatabaseModule, NotificationModule],
  controllers: [HealthController],
})
export class AppModule {}
