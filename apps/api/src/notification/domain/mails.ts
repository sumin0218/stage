import { emailVerificationPayload, type EmailVerificationPayload, type VerificationPurpose } from './payloads.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

// A mail to send, or the code the event stops with instead. These codes are the worker's own;
// the mail service's error codes come from the mail sender.
export type Composed = { mail: MailMessage } | { skip: 'INVALID_PAYLOAD' | 'EXPIRED' };

const purposeLine: Record<VerificationPurpose, string> = {
  ACCOUNT: 'STAGE 운영 계정을 만들려면 아래 인증 코드를 입력하세요.',
  ATTENDEE: '티켓을 받거나 받은 티켓을 확인하려면 아래 인증 코드를 입력하세요.',
};

const clock = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' });

// Plain text only: nothing from the payload is placed into HTML.
// The code is in the subject so it shows in the phone's notification (A2, docs/architecture/api.md).
export function emailVerificationMail(payload: EmailVerificationPayload): MailMessage {
  return {
    to: payload.to,
    subject: `[STAGE] 인증 코드 ${payload.verificationCode}`,
    text: [
      purposeLine[payload.purpose],
      '',
      `인증 코드: ${payload.verificationCode}`,
      `${clock.format(new Date(payload.expiresAt))}까지 입력할 수 있습니다.`,
      '',
      '요청하지 않았다면 이 메일을 무시하세요. 인증 코드는 다른 사람에게 알려 주지 마세요.',
    ].join('\n'),
  };
}

// A code that has expired cannot be used, so it is not sent. This also keeps a mail outage
// from ending in a burst of stale codes once the mail service is back.
export function composeEmailVerification(payload: unknown, now: number): Composed {
  const parsed = emailVerificationPayload.safeParse(payload);
  if (!parsed.success) return { skip: 'INVALID_PAYLOAD' };
  if (Date.parse(parsed.data.expiresAt) <= now) return { skip: 'EXPIRED' };
  return { mail: emailVerificationMail(parsed.data) };
}
