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
