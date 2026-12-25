import { requireDatabaseUrl } from '../src/config.js';
import { DatabaseService } from '../src/database/database.service.js';

async function check() {
  const database = new DatabaseService(requireDatabaseUrl());
  try {
    if (!(await database.isReady())) throw new Error('PostgreSQL unavailable');
    console.log('PostgreSQL connection OK');
  } finally {
    await database.onModuleDestroy();
  }
}

check().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
