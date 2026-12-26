import type { OnModuleDestroy } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { MailMessage } from './domain/mails.js';
import { MailSendError, type MailSender } from './mail-sender.js';

// Bounds how long one send can take, and so how long the worker holds the event's row lock.
// nodemailer's defaults wait minutes for a silent server.
export interface SmtpTimeouts {
  connectionTimeout: number;
  greetingTimeout: number;
  socketTimeout: number;
}

const defaultTimeouts: SmtpTimeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };

type Transport = ReturnType<typeof nodemailer.createTransport>;

export class SmtpMailSender implements MailSender, OnModuleDestroy {
  private readonly transport?: Transport;
  private readonly messageIdDomain: string;

  // Without a URL the sender exists but every send fails as NOT_CONFIGURED, like DatabaseService
  // without DATABASE_URL. The API process builds it but never sends; worker.ts refuses to start without SMTP_URL.
  constructor(url: string | undefined, private readonly from: string, timeouts: SmtpTimeouts = defaultTimeouts) {
    this.messageIdDomain = /@([A-Za-z0-9.-]+)>?\s*$/.exec(from)?.[1] ?? 'stage';
    if (!url) return;
    this.transport = nodemailer.createTransport({
      url,
      pool: true,
      maxConnections: 4,
      ...timeouts,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(message: MailMessage, idempotencyKey: string): Promise<void> {
    if (!this.transport) throw new MailSendError('NOT_CONFIGURED', false);
    try {
      await this.transport.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        // SMTP takes no deduplication key. The event id as Message-ID lets a receiving server or a
        // later mail service recognise the same mail sent twice.
        messageId: `<${idempotencyKey}@${this.messageIdDomain}>`,
      });
    } catch (error) {
      throw toMailSendError(error);
    }
  }

  onModuleDestroy() {
    this.transport?.close();
  }
}

interface SmtpErrorFields {
  code?: unknown;
  responseCode?: unknown;
  command?: unknown;
}

// nodemailer's message carries the server's response text, so only the codes are kept.
// A 5xx reply to this recipient or this message fails the same way every time. Any other failure,
// including a rejected sender or login, comes from the server or our configuration and may pass later.
export function toMailSendError(error: unknown): MailSendError {
  const { code, responseCode, command } = (typeof error === 'object' && error !== null ? error : {}) as SmtpErrorFields;
  if (typeof responseCode === 'number') {
    const aboutThisMail = command === 'RCPT TO' || command === 'DATA';
    return new MailSendError(`SMTP_${responseCode}`, aboutThisMail && responseCode >= 500 && responseCode < 600);
  }
  if (typeof code === 'string') return new MailSendError(code, false);
  return new MailSendError('UNKNOWN', false);
}
