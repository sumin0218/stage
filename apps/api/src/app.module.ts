import { Module } from '@nestjs/common';
import { DatabaseService } from './database/database.service.js';
import { HealthController } from './health.controller.js';
import { readConfig } from './config.js';

@Module({
  controllers: [HealthController],
  providers: [{
    provide: DatabaseService,
    useFactory: () => new DatabaseService(readConfig().DATABASE_URL),
  }],
})
export class AppModule {}
