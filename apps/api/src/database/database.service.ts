import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool?: Pool;
  readonly db;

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
