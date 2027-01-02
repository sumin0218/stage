import { config } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

config({ path: resolve(import.meta.dirname, '../../../.env'), quiet: true });

const environment = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  // The notification worker sends through this server. Locally it is Mailpit (infra/compose.yaml).
  SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
  // A single header line: a line break here could add headers to every mail.
  MAIL_FROM: z.string().regex(/^[^\r\n]*@[^\r\n]*$/).default('STAGE <no-reply@stage.localhost>'),
  // Proxies whose X-Forwarded-For the API believes: comma-separated addresses and CIDR ranges
  // (Fastify trustProxy). Login throttling and the visit referral limit key on the client address, so
  // list both web servers and the proxies in front of them. Unset, the address of the direct peer is used.
  TRUST_PROXY: z.string().regex(/^[0-9A-Fa-f.:/]+(\s*,\s*[0-9A-Fa-f.:/]+)*$/).optional(),
  // The private bucket for posters and photos (docs/adr/0009-image-upload.md). Unset, uploads are 503
  // and image addresses are null. S3_ENDPOINT is set for a local S3-compatible store and switches to
  // path-style addresses. Without the key pair the AWS SDK finds credentials itself (an ECS task role).
  S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/).optional(),
  S3_REGION: z.string().regex(/^[a-z0-9-]+$/).default('ap-northeast-2'),
  S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  // Where verification texts go (docs/adr/0018-phone-verification.md). solapi sends real texts with the
  // three SOLAPI values; mail sends each text as a mail to <phone>@sms.stage.test through SMTP_URL, for
  // development and tests only. Unset, no text is sent and phone verification answers SMS_UNAVAILABLE.
  SMS_PROVIDER: z.enum(['solapi', 'mail']).optional(),
  SOLAPI_API_KEY: z.string().min(1).optional(),
  SOLAPI_API_SECRET: z.string().min(1).optional(),
  // The registered sender number, digits only.
  SOLAPI_SENDER: z.string().regex(/^[0-9]{8,12}$/).optional(),
  // Texts a day, counted from 09:00 KST when SOLAPI's daily limit refills. Set it to that limit so the
  // API stops before SOLAPI rejects. Unset, the API does not count.
  SMS_DAILY_LIMIT: z.coerce.number().int().min(1).optional(),
}).refine((env) => (env.S3_ACCESS_KEY_ID === undefined) === (env.S3_SECRET_ACCESS_KEY === undefined), {
  path: ['S3_SECRET_ACCESS_KEY'],
  message: 'Set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY together',
}).refine((env) => env.SMS_PROVIDER !== 'solapi' || Boolean(env.SOLAPI_API_KEY && env.SOLAPI_API_SECRET && env.SOLAPI_SENDER), {
  path: ['SOLAPI_API_KEY'],
  message: 'Set SOLAPI_API_KEY, SOLAPI_API_SECRET and SOLAPI_SENDER for SMS_PROVIDER=solapi',
});

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = environment.safeParse(env);
  if (!result.success) {
    const keys = result.error.issues.map(issue => issue.path.join('.'));
    throw new Error('Invalid environment variables: ' + keys.join(', '));
  }
  return result.data;
}

export function requireDatabaseUrl() {
  const url = readConfig().DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL in the root .env or shell');
  return url;
}

export function requireSmtpUrl() {
  const url = readConfig().SMTP_URL;
  if (!url) throw new Error('Set SMTP_URL in the root .env or shell');
  return url;
}
