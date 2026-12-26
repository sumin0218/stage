import { sql } from 'drizzle-orm';
import type { Executor } from './transaction.service.js';

// The database's statement_timestamp(), the clock rules are judged by (docs/architecture/erd.md,
// 이메일과 시각). Comparing against it rather than the API's clock keeps both on one time source.
export async function databaseNow(executor: Executor): Promise<Date> {
  const result = await executor.execute<{ ms: number }>(
    sql`SELECT (extract(epoch FROM statement_timestamp()) * 1000)::float8 AS ms`,
  );
  return new Date(Number(result.rows[0].ms));
}
