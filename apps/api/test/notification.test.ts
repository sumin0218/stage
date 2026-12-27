// The notification worker's rules and its SMTP sender, without a database.
// The sender is tested against a small SMTP server in this file, so no mail server is needed.
import assert from 'node:assert/strict';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { describe, test } from 'node:test';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describeError } from '../src/common/describe-error.js';
import { readConfig } from '../src/config.js';
import {
  clubApplicationDecidedMail,
  composeClubApplicationDecided,
  composeEmailVerification,
  emailVerificationMail,
} from '../src/notification/domain/mails.js';
import type { EmailVerificationPayload } from '../src/notification/domain/payloads.js';
import { afterFailure, MAX_ATTEMPTS } from '../src/notification/domain/retry.js';
import { MailSendError } from '../src/notification/mail-sender.js';
import { SmtpMailSender, toMailSendError } from '../src/notification/smtp-mail-sender.js';

const payload: EmailVerificationPayload = {
  to: 'staff@example.com',
  verificationCode: '482913',
  purpose: 'ACCOUNT',
  // 15:12 in Seoul
  expiresAt: '2026-12-26T06:12:00.000Z',
};

describe('retry policy', () => {
  test('waits 30 s, then four times longer each time up to an hour, and stops at the eighth failure', () => {
    const delays = [1, 2, 3, 4, 5, 6, 7].map((failed) => afterFailure(failed, false));
    assert.deepEqual(delays, [30_000, 120_000, 480_000, 1_920_000, 3_600_000, 3_600_000, 3_600_000]
      .map((delayMs) => ({ retry: true, delayMs })));
    assert.equal(MAX_ATTEMPTS, 8);
    assert.deepEqual(afterFailure(8, false), { retry: false });
  });

  test('a permanent failure stops at once', () => {
    assert.deepEqual(afterFailure(1, true), { retry: false });
  });
});

describe('verification mail', () => {
  test('carries the code in the subject and the text, with the expiry in Seoul time', () => {
    const mail = emailVerificationMail(payload);
    assert.equal(mail.to, 'staff@example.com');
    assert.equal(mail.subject, '[STAGE] 인증 코드 482913');
    assert.match(mail.text, /인증 코드: 482913/);
    assert.match(mail.text, /오후 3:12까지 입력할 수 있습니다/);
  });

  test('says what the code is for', () => {
    const account = emailVerificationMail(payload).text;
    const attendee = emailVerificationMail({ ...payload, purpose: 'ATTENDEE' }).text;
    const school = emailVerificationMail({ ...payload, purpose: 'SCHOOL' }).text;
    assert.match(account, /운영 계정/);
    assert.match(attendee, /티켓/);
    assert.match(school, /동아리 등록 신청에 학교 메일/);
  });

  test('an expired code or a payload that does not parse is not sent', () => {
    const before = Date.parse(payload.expiresAt) - 1;
    assert.ok('mail' in composeEmailVerification(payload, before));
    assert.deepEqual(composeEmailVerification(payload, before + 1), { skip: 'EXPIRED' });
    for (const broken of [
      null,
      { ...payload, verificationCode: '12345' },
      { ...payload, to: 'not-an-email' },
      { ...payload, purpose: 'OTHER' },
      { ...payload, extra: true },
    ]) {
      assert.deepEqual(composeEmailVerification(broken, before), { skip: 'INVALID_PAYLOAD' });
    }
  });
});

describe('club application decision mail', () => {
  const approved = { to: 'applicant@example.com', clubName: '랩인', status: 'APPROVED' } as const;
  const rejected = { ...approved, status: 'REJECTED', rejectReason: '공식 계정에서 직책을 확인할 수 없습니다.' } as const;

  test('an approval names the club and says the applicant is its president', () => {
    const mail = clubApplicationDecidedMail(approved);
    assert.equal(mail.to, 'applicant@example.com');
    assert.equal(mail.subject, '[STAGE] 동아리 등록 신청이 승인되었습니다');
    assert.match(mail.text, /랩인 동아리 등록 신청이 승인되었습니다/);
    assert.match(mail.text, /대표/);
  });

  test('a rejection carries its reason and says how to apply again', () => {
    const mail = clubApplicationDecidedMail(rejected);
    assert.equal(mail.subject, '[STAGE] 동아리 등록 신청이 반려되었습니다');
    assert.match(mail.text, /반려 이유: 공식 계정에서 직책을 확인할 수 없습니다\./);
    assert.match(mail.text, /다시 신청/);
  });

  test('a payload that does not parse is not sent', () => {
    assert.ok('mail' in composeClubApplicationDecided(approved));
    assert.ok('mail' in composeClubApplicationDecided(rejected));
    for (const broken of [
      null,
      { ...approved, to: 'not-an-email' },
      { ...approved, clubName: '' },
      { ...approved, rejectReason: '이유' },
      { ...rejected, rejectReason: undefined },
      { ...approved, status: 'PENDING' },
    ]) {
      assert.deepEqual(composeClubApplicationDecided(broken), { skip: 'INVALID_PAYLOAD' });
    }
  });
});

describe('mail errors', () => {
  test('keep only a code, never the response text', () => {
    assert.equal(new MailSendError('SMTP_451', false).code, 'SMTP_451');
    assert.equal(new MailSendError('550 5.1.1 <staff@example.com> unknown', true).code, 'UNKNOWN');
  });

  test('a 5xx reply to the recipient or the message is permanent; other failures are retried', () => {
    const cases: [object, string, boolean][] = [
      [{ responseCode: 550, command: 'RCPT TO', message: '550 5.1.1 <staff@example.com> unknown' }, 'SMTP_550', true],
      [{ responseCode: 554, command: 'DATA' }, 'SMTP_554', true],
      [{ responseCode: 451, command: 'RCPT TO' }, 'SMTP_451', false],
      // A rejected sender or login is our configuration and may pass once it is fixed.
      [{ responseCode: 553, command: 'MAIL FROM' }, 'SMTP_553', false],
      [{ responseCode: 535, command: 'AUTH PLAIN', code: 'EAUTH' }, 'SMTP_535', false],
      [{ code: 'ECONNECTION' }, 'ECONNECTION', false],
      [new Error('boom'), 'UNKNOWN', false],
    ];
    for (const [error, code, permanent] of cases) {
      const mapped = toMailSendError(error);
      assert.deepEqual([mapped.code, mapped.permanent], [code, permanent], JSON.stringify(error));
      assert.equal(mapped.message, 'Mail was not sent');
    }
  });
});

describe('worker logs', () => {
  test('describe a failed query by names, codes and driver phrases, never by its SQL or parameters', () => {
    const timeout = new DrizzleQueryError('select payload from outbox_events', ['staff@example.com'], new Error('Query read timeout'));
    assert.equal(describeError(timeout), 'DrizzleQueryError <- Error "Query read timeout"');
    const refused = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' });
    assert.equal(describeError(refused), 'Error ECONNREFUSED');
  });
});

describe('configuration', () => {
  test('SMTP_URL must be an SMTP URL and MAIL_FROM a single line', () => {
    assert.throws(() => readConfig({ SMTP_URL: 'http://127.0.0.1:1025' }), {
      message: 'Invalid environment variables: SMTP_URL',
    });
    assert.throws(() => readConfig({ MAIL_FROM: 'STAGE <a@b.c>\r\nBcc: x@y.z' }), {
      message: 'Invalid environment variables: MAIL_FROM',
    });
    assert.equal(readConfig({ SMTP_URL: 'smtp://127.0.0.1:1025' }).SMTP_URL, 'smtp://127.0.0.1:1025');
  });
});

interface Received {
  mailFrom: string;
  rcptTo: string[];
  data: string;
}

// Enough SMTP for nodemailer: no extensions, so it sends plainly without STARTTLS.
async function fakeSmtpServer(replies: { mail?: string; rcpt?: string } = {}) {
  const received: Received[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    const reply = (line: string) => socket.write(`${line}\r\n`);
    let buffer = '';
    let inData = false;
    let current: Received = { mailFrom: '', rcptTo: [], data: '' };
    reply('220 fake ESMTP');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          received.push({ ...current, data: buffer.slice(0, end) });
          buffer = buffer.slice(end + 5);
          inData = false;
          current = { mailFrom: '', rcptTo: [], data: '' };
          reply('250 queued');
          continue;
        }
        const newline = buffer.indexOf('\r\n');
        if (newline < 0) return;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === 'EHLO' || verb === 'HELO') reply('250 fake');
        else if (verb === 'MAIL') {
          current.mailFrom = line;
          reply(replies.mail ?? '250 ok');
        } else if (verb === 'RCPT') {
          current.rcptTo.push(line);
          reply(replies.rcpt ?? '250 ok');
        } else if (verb === 'DATA') {
          inData = true;
          reply('354 go ahead');
        } else if (verb === 'QUIT') {
          reply('221 bye');
          socket.end();
        } else reply('250 ok');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `smtp://127.0.0.1:${port}`,
    received,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const fastTimeouts = { connectionTimeout: 2000, greetingTimeout: 2000, socketTimeout: 2000 };
const message = emailVerificationMail(payload);

describe('SMTP sender', () => {
  test('sends from MAIL_FROM with the event id as Message-ID', async (t) => {
    const smtp = await fakeSmtpServer();
    const sender = new SmtpMailSender(smtp.url, 'STAGE <no-reply@stage.example>', fastTimeouts);
    t.after(() => smtp.close());
    t.after(() => sender.onModuleDestroy());
    const eventId = '0194a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    await sender.send(message, eventId);
    assert.equal(smtp.received.length, 1);
    const [mail] = smtp.received;
    assert.match(mail.mailFrom, /<no-reply@stage\.example>/);
    assert.deepEqual(mail.rcptTo.map((line) => /<(.+)>/.exec(line)?.[1]), ['staff@example.com']);
    assert.match(mail.data, new RegExp(`^Message-ID: <${eventId}@stage\\.example>$`, 'im'));
    assert.match(mail.data, /^Subject: =\?UTF-8\?/im);
  });

  test('a rejected recipient is a permanent failure that keeps only the code', async (t) => {
    const smtp = await fakeSmtpServer({ rcpt: '550 5.1.1 <staff@example.com> user unknown' });
    const sender = new SmtpMailSender(smtp.url, 'STAGE <no-reply@stage.example>', fastTimeouts);
    t.after(() => smtp.close());
    t.after(() => sender.onModuleDestroy());
    await assert.rejects(sender.send(message, 'event-id'), (error: unknown) => {
      assert.ok(error instanceof MailSendError);
      assert.deepEqual([error.code, error.permanent, error.message], ['SMTP_550', true, 'Mail was not sent']);
      return true;
    });
    assert.equal(smtp.received.length, 0);
  });

  test('a busy recipient server is retried', async (t) => {
    const smtp = await fakeSmtpServer({ rcpt: '451 4.7.1 try again later' });
    const sender = new SmtpMailSender(smtp.url, 'STAGE <no-reply@stage.example>', fastTimeouts);
    t.after(() => smtp.close());
    t.after(() => sender.onModuleDestroy());
    await assert.rejects(sender.send(message, 'event-id'), { code: 'SMTP_451', permanent: false });
  });

  test('an unreachable server is retried', async (t) => {
    const smtp = await fakeSmtpServer();
    await smtp.close();
    const sender = new SmtpMailSender(smtp.url, 'STAGE <no-reply@stage.example>', fastTimeouts);
    t.after(() => sender.onModuleDestroy());
    await assert.rejects(sender.send(message, 'event-id'), (error: unknown) => {
      assert.ok(error instanceof MailSendError);
      assert.match(error.code, /^E[A-Z]+$/);
      assert.equal(error.permanent, false);
      return true;
    });
  });

  test('without SMTP_URL every send fails as NOT_CONFIGURED', async () => {
    const sender = new SmtpMailSender(undefined, 'STAGE <no-reply@stage.example>');
    await assert.rejects(sender.send(message, 'event-id'), { code: 'NOT_CONFIGURED', permanent: false });
  });
});
