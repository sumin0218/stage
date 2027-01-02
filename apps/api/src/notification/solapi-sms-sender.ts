import { createHmac, randomBytes } from 'node:crypto';
import { SmsSendError, type SmsSender } from './sms-sender.js';

export interface SolapiConfig {
  apiKey: string;
  apiSecret: string;
  // The registered sender number, digits only (발신번호 사전등록제).
  sender: string;
}

const endpoint = 'https://api.solapi.com/messages/v4/send-many/fast';
const saltAlphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

// SOLAPI's HMAC header: the signature is the hex HMAC-SHA256 of date + salt under the API secret.
export function solapiAuthorization(config: Pick<SolapiConfig, 'apiKey' | 'apiSecret'>, date: string, salt: string): string {
  const signature = createHmac('sha256', config.apiSecret).update(date + salt).digest('hex');
  return `HMAC-SHA256 apiKey=${config.apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

export function solapiSalt(length = 32): string {
  return [...randomBytes(length)].map((byte) => saltAlphabet[byte % saltAlphabet.length]).join('');
}

interface SendResult {
  failedMessageList?: { statusCode?: unknown }[];
}

// One text per request, without the SDK: its retries would hold a three-minute code's request longer
// (docs/adr/0018-phone-verification.md). A text SOLAPI did not take fails with its code only.
export class SolapiSmsSender implements SmsSender {
  constructor(
    private readonly config: SolapiConfig,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly timeoutMs = 5_000,
  ) {}

  async send(to: string, text: string): Promise<void> {
    const date = this.now().toISOString().replace(/\.\d{3}Z$/, 'Z');
    let response: Response;
    try {
      response = await this.fetcher(endpoint, {
        method: 'POST',
        headers: {
          Authorization: solapiAuthorization(this.config, date, solapiSalt()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messages: [{ to, from: this.config.sender, text }] }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new SmsSendError((error as { name?: unknown }).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK');
    }
    const body = (await response.json().catch(() => undefined)) as (SendResult & { errorCode?: unknown }) | undefined;
    if (!response.ok) {
      throw new SmsSendError(typeof body?.errorCode === 'string' ? body.errorCode : `HTTP_${response.status}`);
    }
    const failed = body?.failedMessageList?.[0];
    if (failed) throw new SmsSendError(`SOLAPI_${typeof failed.statusCode === 'string' ? failed.statusCode : 'FAILED'}`);
  }
}
