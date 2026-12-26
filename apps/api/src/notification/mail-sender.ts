import type { MailMessage } from './domain/mails.js';

// The worker sends through this port. Locally it is SMTP to Mailpit; the production mail service is chosen in #58.
export const MAIL_SENDER = Symbol('MAIL_SENDER');

export interface MailSender {
  // idempotencyKey is the outbox event id. A mail service that takes a deduplication key gets it,
  // so a mail sent again after a crash between sending and marking it SENT can be dropped (R36).
  send(message: MailMessage, idempotencyKey: string): Promise<void>;
}

// code is what outbox_events.last_error_code keeps: an error code, never the service's response text.
// Anything that does not look like a code is stored as UNKNOWN.
export class MailSendError extends Error {
  readonly code: string;

  constructor(code: string, readonly permanent: boolean) {
    super('Mail was not sent');
    this.name = 'MailSendError';
    this.code = /^[A-Z0-9_]{1,32}$/.test(code) ? code : 'UNKNOWN';
  }
}
