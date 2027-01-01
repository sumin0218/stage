import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const eslint = new ESLint({ cwd: apiRoot });

async function problems(file: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath: `${apiRoot}src/${file}` });
  return result.messages.map((message) => message.ruleId).filter((rule) => rule !== '@typescript-eslint/no-unused-vars');
}

test('a context reaches another context only through its facade, module or schema', async () => {
  const blocked = [
    "import { ShowRepository } from '../show/show.repository.js';",
    "import { publish } from '../show/publish/publish.service.js';",
    "export * from '../club/club.service.js';",
    "export async function load() { return import('../checkin/checkin.service.js'); }",
  ];
  for (const code of blocked) {
    assert.deepEqual(await problems('ticketing/ticketing.service.ts', code), ['stage/context-boundaries'], code);
  }

  const allowed = [
    "import { ShowFacade } from '../show/show.facade.js';",
    "import { ShowModule } from '../show/show.module.js';",
    "import { shows } from '../show/show.schema.js';",
    "import { DatabaseService } from '../database/database.service.js';",
    "import { AppError } from '../common/app-error.js';",
    "import { TicketRepository } from './ticket/ticket.repository.js';",
  ];
  for (const code of allowed) {
    assert.deepEqual(await problems('ticketing/ticketing.service.ts', code), [], code);
  }
});

test('booking and ticket share code only through ticketing/domain', async () => {
  assert.deepEqual(
    await problems('ticketing/booking/booking.service.ts', "import { TicketRepository } from '../ticket/ticket.repository.js';"),
    ['stage/context-boundaries'],
  );
  assert.deepEqual(
    await problems('ticketing/ticket/ticket.service.ts', "import { BookingService } from '../booking/booking.service.js';"),
    ['stage/context-boundaries'],
  );
  assert.deepEqual(
    await problems('ticketing/booking/booking.service.ts', "import { issue } from '../domain/inventory.js';"),
    [],
  );
});

test('domain code imports no framework or database package', async () => {
  for (const code of [
    "import { Injectable } from '@nestjs/common';",
    "import { eq } from 'drizzle-orm';",
    "import { Pool } from 'pg';",
  ]) {
    assert.deepEqual(await problems('ticketing/domain/inventory.ts', code), ['no-restricted-imports'], code);
  }
  assert.deepEqual(await problems('ticketing/domain/inventory.ts', "import { z } from 'zod';"), []);
});
