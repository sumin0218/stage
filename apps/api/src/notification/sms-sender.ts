// Sends one text message while the request that asked for it waits (docs/adr/0018-phone-verification.md).
// Mail goes through the outbox, but a verification code lasts three minutes, so the caller has to know at
// once whether the text went out and roll its verification back if not.
export const SMS_SENDER = Symbol('SMS_SENDER');

export interface SmsSender {
  send(to: string, text: string): Promise<void>;
}

// code is all that is logged: the provider's error code, never its response text, the number or the
// message (ADR 0014). Anything that does not look like a code is UNKNOWN.
export class SmsSendError extends Error {
  readonly code: string;

  constructor(code: string) {
    super('Text message was not sent');
    this.name = 'SmsSendError';
    this.code = /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : 'UNKNOWN';
  }
}

// SMS_PROVIDER unset: nothing is sent, so sign-up finishes without a phone and asks for it later.
export class UnconfiguredSmsSender implements SmsSender {
  send(): Promise<void> {
    return Promise.reject(new SmsSendError('NOT_CONFIGURED'));
  }
}
