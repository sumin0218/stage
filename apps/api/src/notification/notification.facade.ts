import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { TransactionService } from '../database/transaction.service.js';
import {
  clubApplicationDecidedPayload,
  emailVerificationPayload,
  type ClubApplicationDecidedPayload,
  type VerificationPurpose,
} from './domain/payloads.js';
import { verificationText } from './domain/texts.js';
import { OutboxRepository } from './outbox.repository.js';
import { SMS_SENDER, SmsSendError, type SmsSender } from './sms-sender.js';

export interface EmailVerificationMailRequest {
  to: string;
  verificationCode: string;
  purpose: VerificationPurpose;
  expiresAt: Date;
}

// What other contexts call to have a mail or a text sent. Mail is not sent here: the event is recorded
// in the caller's transaction and the notification worker sends it after that transaction commits. A
// verification text is sent at once (docs/adr/0018-phone-verification.md).
@Injectable()
export class NotificationFacade {
  private readonly logger = new Logger(NotificationFacade.name);

  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  // D49: sends the phone verification code now. Called inside the transaction that recorded the code, so
  // SMS_UNAVAILABLE rolls that record back. Only the provider's error code is logged (ADR 0014).
  async sendVerificationText(phone: string, verificationCode: string): Promise<void> {
    try {
      await this.sms.send(phone, verificationText(verificationCode));
    } catch (error) {
      this.logger.warn(`Verification text not sent: ${error instanceof SmsSendError ? error.code : 'UNKNOWN'}`);
      throw new AppError('SMS_UNAVAILABLE');
    }
  }

  // R35: the event commits or rolls back with the verification request that caused it.
  // Returns the event id.
  async requestEmailVerificationMail(request: EmailVerificationMailRequest): Promise<string> {
    if (!this.transactions.active) {
      throw new Error('requestEmailVerificationMail() must be called inside run(), with its cause');
    }
    const payload = emailVerificationPayload.parse({ ...request, expiresAt: request.expiresAt.toISOString() });
    return this.outbox.add('EMAIL_VERIFICATION', payload);
  }

  // R35, R44: the event commits or rolls back with the decision on the club application.
  async requestClubApplicationDecidedMail(request: ClubApplicationDecidedPayload): Promise<string> {
    if (!this.transactions.active) {
      throw new Error('requestClubApplicationDecidedMail() must be called inside run(), with its decision');
    }
    return this.outbox.add('CLUB_APPLICATION_DECIDED', clubApplicationDecidedPayload.parse(request));
  }
}
