import { defineConfig } from 'drizzle-kit';
import { config } from 'dotenv';

config({ path: '../../.env', quiet: true });
const url = process.env.DATABASE_URL;
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  ...(url ? { dbCredentials: { url } } : {}),
});
