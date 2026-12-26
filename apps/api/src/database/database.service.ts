import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AppError } from '../common/app-error.js';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool?: Pool;
  readonly db?: Database;

  constructor(url?: string) {
    if (!url) return;
    this.pool = new Pool({
      connectionString: url,
      max: 10,
      connectionTimeoutMillis: 1500,
      query_timeout: 1500,
    });
    this.pool.on('error', () => this.logger.error('Idle PostgreSQL connection lost'));
    this.db = drizzle(this.pool, { schema, casing: 'snake_case' });
  }

  // The database for a request. Without DATABASE_URL the request fails with 503 SERVICE_UNAVAILABLE.
  connection(): Database {
    if (!this.db) throw new AppError('SERVICE_UNAVAILABLE');
    return this.db;
  }

  async isReady(): Promise<boolean> {
    if (!this.db) return false;
    try {
      await this.db.execute(sql`SELECT 1`);
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy() {
    await this.pool?.end();
  }
}
