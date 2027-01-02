import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { requireDatabaseUrl, requireSmtpUrl } from './config.js';
import { DatabaseModule } from './database/database.module.js';
import { NotificationModule } from './notification/notification.module.js';
import { NotificationWorker } from './notification/notification.worker.js';
import { SmsModule } from './notification/sms.module.js';

// The notification worker, a process of its own next to the API (docs/architecture/contexts.md).
// It boots only NotificationModule, its database connection and the text sender the module's facade
// needs, without HTTP. The worker itself sends no texts.
@Module({ imports: [DatabaseModule, SmsModule, NotificationModule] })
class WorkerModule {}

async function bootstrap() {
  requireDatabaseUrl();
  requireSmtpUrl();
  const app = await NestFactory.createApplicationContext(WorkerModule, { abortOnError: false });
  const worker = app.get(NotificationWorker);
  worker.start();

  // Stop taking events, let the ones in progress finish, then close the pool and the SMTP connections.
  const shutdown = async (signal: string) => {
    new Logger('Worker').log(`${signal} received, stopping`);
    await worker.stop();
    await app.close();
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch(error => {
  console.error(error instanceof Error ? error.message : 'Worker startup failed');
  process.exitCode = 1;
});
