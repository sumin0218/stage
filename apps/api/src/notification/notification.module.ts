import { Module } from '@nestjs/common';
import { readConfig } from '../config.js';
import { MAIL_SENDER } from './mail-sender.js';
import { NotificationFacade } from './notification.facade.js';
import { NotificationWorker } from './notification.worker.js';
import { OutboxRepository } from './outbox.repository.js';
import { SmtpMailSender } from './smtp-mail-sender.js';

// The API imports this module for the facade. worker.ts boots it alone and starts the worker. The text
// sender comes from SmsModule, which the API and the worker import next to this one.
@Module({
  providers: [
    OutboxRepository,
    NotificationFacade,
    NotificationWorker,
    {
      provide: MAIL_SENDER,
      useFactory: () => {
        const { SMTP_URL, MAIL_FROM } = readConfig();
        return new SmtpMailSender(SMTP_URL, MAIL_FROM);
      },
    },
  ],
  exports: [NotificationFacade],
})
export class NotificationModule {}
