import { Global, Module } from '@nestjs/common';
import { readConfig } from '../config.js';
import { MailSmsSender } from './mail-sms-sender.js';
import { SmtpMailSender } from './smtp-mail-sender.js';
import { SMS_SENDER, UnconfiguredSmsSender, type SmsSender } from './sms-sender.js';
import { SolapiSmsSender } from './solapi-sms-sender.js';

// SMS_PROVIDER picks the sender (docs/adr/0018-phone-verification.md).
export function smsSenderFromConfig(): SmsSender {
  const config = readConfig();
  if (config.SMS_PROVIDER === 'solapi') {
    // readConfig refuses solapi without all three values.
    return new SolapiSmsSender({ apiKey: config.SOLAPI_API_KEY!, apiSecret: config.SOLAPI_API_SECRET!, sender: config.SOLAPI_SENDER! });
  }
  if (config.SMS_PROVIDER === 'mail') return new MailSmsSender(new SmtpMailSender(config.SMTP_URL, config.MAIL_FROM));
  return new UnconfiguredSmsSender();
}

// The verification text sender, global like image storage: database tests build the app with their
// own global module that provides SMS_SENDER in memory.
@Global()
@Module({
  providers: [{ provide: SMS_SENDER, useFactory: smsSenderFromConfig }],
  exports: [SMS_SENDER],
})
export class SmsModule {}
