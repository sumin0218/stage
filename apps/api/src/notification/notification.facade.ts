import { Inject, Injectable } from '@nestjs/common';
import { TransactionService } from '../database/transaction.service.js';
import {
  clubApplicationDecidedPayload,
  emailVerificationPayload,
  type ClubApplicationDecidedPayload,
  type VerificationPurpose,
} from './domain/payloads.js';
import { OutboxRepository } from './outbox.repository.js';

export interface EmailVerificationMailRequest {
  to: string;
  verificationCode: string;
  purpose: VerificationPurpose;
  expiresAt: Date;
}

// What other contexts call to have a mail sent. Nothing is sent here: the event is recorded in the
// caller's transaction and the notification worker sends it after that transaction commits.
@Injectable()
export class NotificationFacade {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
  ) {}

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
