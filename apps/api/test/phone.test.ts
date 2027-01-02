// Phone verification without a database: number and birth date rules, the client address limit, the
// SOLAPI and mail text senders, the facade's failure handling and the SMS settings (ADR 0018).
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, test } from 'node:test';
import { Logger, type LoggerService } from '@nestjs/common';
import { normalizePhone } from '../src/auth/domain/phone.js';
import { PhoneSendThrottle } from '../src/auth/domain/phone-send-throttle.js';
import { birthDateProblem, isOldEnough, koreaToday, latestAdmissionYear, needsProfileSetup } from '../src/auth/domain/profile.js';
import { AppError } from '../src/common/app-error.js';
import { readConfig } from '../src/config.js';
import { verificationText } from '../src/notification/domain/texts.js';
import { MailSendError } from '../src/notification/mail-sender.js';
import { MailSmsSender } from '../src/notification/mail-sms-sender.js';
import { NotificationFacade } from '../src/notification/notification.facade.js';
import type { SmtpMailSender } from '../src/notification/smtp-mail-sender.js';
import { SmsSendError, UnconfiguredSmsSender, type SmsSender } from '../src/notification/sms-sender.js';
import { solapiAuthorization, solapiSalt, SolapiSmsSender } from '../src/notification/solapi-sms-sender.js';

describe('phone numbers (R64)', () => {
  test('digits, spaces and hyphens become one number of digits', () => {
    for (const input of ['010-1234-5678', '010 1234 5678', '01012345678', ' 010-1234-5678 ']) {
      assert.equal(normalizePhone(input), '01012345678', input);
    }
    assert.equal(normalizePhone('011-123-4567'), '0111234567');
    assert.equal(normalizePhone('019 1234 5678'), '01912345678');
  });

  test('anything but a Korean mobile number is refused, not stripped', () => {
    for (const input of ['', '010-1234-56', '0101234567890', '02-1234-5678', '015-1234-5678', '+82 10-1234-5678', '010.1234.5678', '010-1234-567８', '010-1234-5678\n']) {
      assert.equal(normalizePhone(input), undefined, input);
    }
  });
});

describe('birth dates and school years (R51)', () => {
  // 2027-01-02 09:30 in Seoul, 00:30 UTC.
  const now = new Date('2027-01-02T00:30:00Z');

  test('today is the date in Korea', () => {
    assert.equal(koreaToday(new Date('2027-01-01T14:59:59Z')), '2027-01-01');
    assert.equal(koreaToday(new Date('2027-01-01T15:00:00Z')), '2027-01-02');
  });

  test('만 14세 is reached on the 14th birthday, and 29 February turns it on 1 March', () => {
    assert.equal(isOldEnough('2013-01-02', '2027-01-02'), true);
    assert.equal(isOldEnough('2013-01-03', '2027-01-02'), false);
    assert.equal(isOldEnough('2012-02-29', '2026-02-28'), false);
    assert.equal(isOldEnough('2012-02-29', '2026-03-01'), true);
    assert.equal(birthDateProblem('2013-01-02', now), undefined);
    assert.equal(birthDateProblem('2013-01-03', now), 'age');
  });

  test('a birth date is from 1900-01-01 to today', () => {
    assert.equal(birthDateProblem('1900-01-01', now), undefined);
    assert.equal(birthDateProblem('1899-12-31', now), 'range');
    assert.equal(birthDateProblem('2027-01-03', now), 'range');
  });

  test('a 학번 can be next year, in Korean time', () => {
    assert.equal(latestAdmissionYear(now), 2028);
    assert.equal(latestAdmissionYear(new Date('2026-12-31T14:59:59Z')), 2027);
  });

  test('보완 필요 until both the phone and the birth date are there', () => {
    assert.equal(needsProfileSetup({ phone: null, birthDate: '2000-01-01' }), true);
    assert.equal(needsProfileSetup({ phone: '01012345678', birthDate: null }), true);
    assert.equal(needsProfileSetup({ phone: '01012345678', birthDate: '2000-01-01' }), false);
  });
});

describe('client address limit (R65)', () => {
  test('twenty requests an hour per address, then the wait until the oldest leaves', () => {
    let clock = new Date('2027-01-02T00:00:00Z');
    const throttle = new PhoneSendThrottle(() => clock);
    for (let taken = 0; taken < 20; taken++) {
      assert.equal(throttle.take('10.0.0.1'), 0);
      clock = new Date(clock.getTime() + 60_000);
    }
    // The first of the twenty was 20 minutes ago.
    assert.equal(throttle.take('10.0.0.1'), 40 * 60);
    assert.equal(throttle.take('10.0.0.2'), 0);
    clock = new Date('2027-01-02T01:00:00.001Z');
    assert.equal(throttle.take('10.0.0.1'), 0);
  });

  test('keeps at most the given number of addresses, forgetting the least recent', () => {
    const throttle = new PhoneSendThrottle(() => new Date(), 2);
    throttle.take('a');
    throttle.take('b');
    throttle.take('c');
    assert.equal(throttle.size, 2);
  });
});

describe('SOLAPI text sender', () => {
  const config = { apiKey: 'NCSTESTKEY', apiSecret: 'test-secret', sender: '0212345678' };
  const now = () => new Date('2027-01-02T03:04:05.678Z');
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  test('signs date + salt with the API secret', () => {
    const header = solapiAuthorization(config, '2027-01-02T03:04:05Z', 'a'.repeat(32));
    const signature = createHmac('sha256', 'test-secret').update(`2027-01-02T03:04:05Z${'a'.repeat(32)}`).digest('hex');
    assert.equal(header, `HMAC-SHA256 apiKey=NCSTESTKEY, date=2027-01-02T03:04:05Z, salt=${'a'.repeat(32)}, signature=${signature}`);
    assert.match(solapiSalt(), /^[0-9A-Za-z]{32}$/);
    assert.notEqual(solapiSalt(), solapiSalt());
  });

  test('posts one message from the registered number', async () => {
    const requests: { url: string; init: RequestInit }[] = [];
    const sender = new SolapiSmsSender(config, async (url, init) => {
      requests.push({ url: String(url), init: init! });
      return json(200, { groupInfo: { count: { total: 1 } }, failedMessageList: [] });
    }, now);
    await sender.send('01012345678', verificationText('482913'));
    assert.equal(requests.length, 1);
    const [{ url, init }] = requests;
    assert.equal(url, 'https://api.solapi.com/messages/v4/send-many/fast');
    assert.equal(init.method, 'POST');
    const headers = init.headers as Record<string, string>;
    assert.match(headers.Authorization!, /^HMAC-SHA256 apiKey=NCSTESTKEY, date=2027-01-02T03:04:05Z, salt=[0-9A-Za-z]{32}, signature=[0-9a-f]{64}$/);
    assert.deepEqual(JSON.parse(String(init.body)), {
      messages: [{ to: '01012345678', from: '0212345678', text: '[STAGE] 인증번호 482913 (3분 안에 입력해 주세요)' }],
    });
    assert.ok(init.signal);
  });

  test('a refusal fails with its code only, never the response text', async () => {
    const failing = (response: () => Response | Promise<Response>) => new SolapiSmsSender(config, async () => response(), now);
    const cases: [() => Response | Promise<Response>, string][] = [
      [() => json(400, { errorCode: 'ValidationError', errorMessage: '01012345678 is not valid' }), 'ValidationError'],
      [() => json(200, { failedMessageList: [{ to: '01012345678', statusCode: '1062', statusMessage: '발신번호 미등록' }] }), 'SOLAPI_1062'],
      [() => new Response('<html>bad gateway</html>', { status: 502 }), 'HTTP_502'],
      [() => json(403, { errorCode: 'Forbidden: 01012345678' }), 'UNKNOWN'],
      [() => Promise.reject(new DOMException('timed out', 'TimeoutError')), 'TIMEOUT'],
      [() => Promise.reject(new TypeError('fetch failed')), 'NETWORK'],
    ];
    for (const [response, code] of cases) {
      await assert.rejects(failing(response).send('01012345678', verificationText('482913')), (error: unknown) => {
        assert.ok(error instanceof SmsSendError);
        assert.equal(error.code, code);
        assert.ok(!error.message.includes('01012345678'));
        return true;
      });
    }
  });
});

describe('mail text sender for development and tests', () => {
  test('sends the text as a mail to <phone>@sms.stage.test', async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    let closed = false;
    const mail = {
      send: async (message: { to: string; subject: string; text: string }) => void sent.push(message),
      onModuleDestroy: () => (closed = true),
    } as unknown as SmtpMailSender;
    const sender = new MailSmsSender(mail);
    await sender.send('01012345678', verificationText('482913'));
    assert.deepEqual(sent, [{ to: '01012345678@sms.stage.test', subject: verificationText('482913'), text: verificationText('482913') }]);
    sender.onModuleDestroy();
    assert.ok(closed);
  });

  test('a mail failure is a text failure with the mail code', async () => {
    const mail = { send: async () => Promise.reject(new MailSendError('SMTP_550', true)) } as unknown as SmtpMailSender;
    await assert.rejects(new MailSmsSender(mail).send('01012345678', 'x'), (error: unknown) => error instanceof SmsSendError && error.code === 'SMTP_550');
  });
});

describe('verification text', () => {
  test('fits one SMS of 90 bytes with Korean counted as two', () => {
    const text = verificationText('482913');
    const bytes = [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x7f ? 2 : 1), 0);
    assert.ok(bytes <= 90, String(bytes));
  });

  test('a failed text is SMS_UNAVAILABLE and only the error code is logged', async () => {
    const logs: string[] = [];
    const capture: LoggerService = {
      log: (message) => void logs.push(String(message)),
      warn: (message) => void logs.push(String(message)),
      error: (message) => void logs.push(String(message)),
    };
    Logger.overrideLogger(capture);
    try {
      const failing: SmsSender = { send: () => Promise.reject(new SmsSendError('ValidationError')) };
      const facade = new NotificationFacade(undefined as never, undefined as never, failing);
      await assert.rejects(facade.sendVerificationText('01012345678', '482913'), (error: unknown) => error instanceof AppError && error.code === 'SMS_UNAVAILABLE');
      await assert.rejects(
        new NotificationFacade(undefined as never, undefined as never, new UnconfiguredSmsSender()).sendVerificationText('01012345678', '482913'),
        (error: unknown) => error instanceof AppError && error.code === 'SMS_UNAVAILABLE',
      );
    } finally {
      Logger.overrideLogger(false);
    }
    assert.deepEqual(logs, ['Verification text not sent: ValidationError', 'Verification text not sent: NOT_CONFIGURED']);
  });
});

describe('SMS settings', () => {
  test('solapi needs its key, secret and sender number', () => {
    assert.throws(() => readConfig({ SMS_PROVIDER: 'solapi' }), /SOLAPI_API_KEY/);
    assert.throws(() => readConfig({ SMS_PROVIDER: 'solapi', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's' }), /SOLAPI_API_KEY/);
    assert.throws(() => readConfig({ SMS_PROVIDER: 'solapi', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SOLAPI_SENDER: '02-1234-5678' }), /SOLAPI_SENDER/);
    const config = readConfig({ SMS_PROVIDER: 'solapi', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SOLAPI_SENDER: '0212345678' });
    assert.equal(config.SMS_PROVIDER, 'solapi');
  });

  test('the provider is solapi, mail or unset, and the daily limit is a positive count', () => {
    assert.equal(readConfig({}).SMS_PROVIDER, undefined);
    assert.equal(readConfig({ SMS_PROVIDER: 'mail' }).SMS_PROVIDER, 'mail');
    assert.throws(() => readConfig({ SMS_PROVIDER: 'twilio' }), /SMS_PROVIDER/);
    assert.equal(readConfig({ SMS_DAILY_LIMIT: '50' }).SMS_DAILY_LIMIT, 50);
    assert.throws(() => readConfig({ SMS_DAILY_LIMIT: '0' }), /SMS_DAILY_LIMIT/);
  });
});
