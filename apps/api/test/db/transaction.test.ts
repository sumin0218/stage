// TransactionService against a migrated, isolated PostgreSQL (pnpm db:migrate, then pnpm test:db).
// Every run() here ends by throwing, so the transaction is rolled back and no rows are left behind.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import { DrizzleQueryError, like, sql } from 'drizzle-orm';
import { requireDatabaseUrl } from '../../src/config.js';
import { DatabaseService } from '../../src/database/database.service.js';
import { clubs } from '../../src/database/schema.js';
import { TransactionService } from '../../src/database/transaction.service.js';

const database = new DatabaseService(requireDatabaseUrl());
const transactions = new TransactionService(database);
after(() => database.onModuleDestroy());

class Rollback extends Error {
  constructor(readonly value?: unknown) {
    super('rollback');
  }
}

const prefix = () => `tx-${randomBytes(6).toString('hex')}`;

async function transactionId() {
  const result = await transactions.executor().execute<{ id: string }>(sql`SELECT txid_current()::text AS id`);
  return result.rows[0].id;
}

async function addClub(slug: string) {
  await transactions.executor().insert(clubs).values({ genre: 'HIP_HOP', slug, name: 'Club' });
}

async function clubCount(slugPrefix: string) {
  const rows = await transactions.executor().select({ slug: clubs.slug }).from(clubs).where(like(clubs.slug, `${slugPrefix}%`));
  return rows.length;
}

test('a nested run joins the open transaction and an error rolls back all of it', async () => {
  const slug = prefix();
  assert.equal(transactions.active, false);
  await assert.rejects(
    transactions.run(async () => {
      const outer = await transactionId();
      await addClub(`${slug}-outer`);
      // A facade called by the service runs in the same transaction.
      await transactions.run(async () => {
        assert.equal(await transactionId(), outer);
        await addClub(`${slug}-inner`);
      });
      assert.equal(await clubCount(slug), 2);
      throw new Rollback();
    }),
    Rollback,
  );
  assert.equal(transactions.active, false);
  assert.equal(await clubCount(slug), 0);
});

test('an error thrown in a nested run rolls back the work before it', async () => {
  const slug = prefix();
  await assert.rejects(
    transactions.run(async () => {
      await addClub(`${slug}-outer`);
      await transactions.run(async () => {
        await addClub(`${slug}-inner`);
        throw new Rollback();
      });
    }),
    Rollback,
  );
  assert.equal(await clubCount(slug), 0);
});

test('a failed savepoint is undone and the transaction goes on', async () => {
  const slug = prefix();
  await assert.rejects(
    transactions.run(async () => {
      await addClub(`${slug}-first`);
      await assert.rejects(
        transactions.savepoint(() => addClub(`${slug}-first`)),
        (error) => {
          assert.ok(error instanceof DrizzleQueryError);
          assert.equal((error.cause as { constraint?: string }).constraint, 'clubs_slug_key');
          return true;
        },
      );
      await addClub(`${slug}-second`);
      assert.equal(await clubCount(slug), 2);
      throw new Rollback();
    }),
    Rollback,
  );
  assert.equal(await clubCount(slug), 0);
});

test('concurrent runs get their own transactions', async () => {
  const slug = prefix();
  const attempt = (name: string) =>
    transactions
      .run(async () => {
        await addClub(`${slug}-${name}`);
        // Each run sees only its own uncommitted row.
        throw new Rollback({ id: await transactionId(), count: await clubCount(slug) });
      })
      .catch((error: unknown) => {
        assert.ok(error instanceof Rollback);
        return error.value as { id: string; count: number };
      });
  const [a, b] = await Promise.all([attempt('a'), attempt('b')]);
  assert.notEqual(a.id, b.id);
  assert.equal(a.count, 1);
  assert.equal(b.count, 1);
  assert.equal(await clubCount(slug), 0);
});

test('savepoint needs an open transaction', async () => {
  await assert.rejects(transactions.savepoint(async () => undefined), /inside run\(\)/);
});

// These runs commit, but write nothing.
test('afterCommit runs once the outermost run commits, in the order given, and never on rollback', async () => {
  const ran: string[] = [];
  const result = await transactions.run(async () => {
    transactions.afterCommit(() => ran.push('outer'));
    await transactions.run(async () => {
      transactions.afterCommit(() => ran.push('nested'));
    });
    assert.deepEqual(ran, [], 'nothing runs before the commit');
    return 'done';
  });
  assert.equal(result, 'done');
  assert.deepEqual(ran, ['outer', 'nested']);

  await assert.rejects(
    transactions.run(async () => {
      transactions.afterCommit(() => ran.push('rolled back'));
      throw new Rollback();
    }),
    Rollback,
  );
  assert.deepEqual(ran, ['outer', 'nested']);
});

test('afterCommit given in an undone savepoint is dropped with it', async () => {
  const ran: string[] = [];
  await transactions.run(async () => {
    await transactions.savepoint(async () => {
      transactions.afterCommit(() => ran.push('kept'));
    });
    await assert.rejects(
      transactions.savepoint(async () => {
        transactions.afterCommit(() => ran.push('undone'));
        throw new Rollback();
      }),
      Rollback,
    );
  });
  assert.deepEqual(ran, ['kept']);
});

test('afterCommit needs an open transaction', () => {
  assert.throws(() => transactions.afterCommit(() => undefined), /inside run\(\)/);
});
