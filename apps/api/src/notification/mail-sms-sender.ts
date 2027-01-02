import { randomUUID } from 'node:crypto';
import type { OnModuleDestroy } from '@nestjs/common';
import { MailSendError } from './mail-sender.js';
import type { SmtpMailSender } from './smtp-mail-sender.js';
import { SmsSendError, type SmsSender } from './sms-sender.js';

// The text inbox of development and tests (ADR 0014, 0018). Each text goes as a mail to
// <phone>@sms.stage.test, subject and body the text itself, so e2e reads codes from Mailpit the way it
// reads mailed codes. Never set SMS_PROVIDER=mail in production: .test addresses reach no one.
export const smsInboxDomain = 'sms.stage.test';

export class MailSmsSender implements SmsSender, OnModuleDestroy {
  constructor(private readonly mail: SmtpMailSender) {}

  async send(to: string, text: string): Promise<void> {
    try {
      await this.mail.send({ to: `${to}@${smsInboxDomain}`, subject: text, text }, randomUUID());
    } catch (error) {
      throw new SmsSendError(error instanceof MailSendError ? error.code : 'UNKNOWN');
    }
  }

  onModuleDestroy() {
    this.mail.onModuleDestroy();
  }
}
