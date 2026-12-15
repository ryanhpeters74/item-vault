import { TransactionClosedError, type SqlExecutor } from '@/db/driver';
import { openRawTestDriver } from '../support/testDb';

async function setup() {
  const { driver } = openRawTestDriver();
  await driver.exec('CREATE TABLE t (v INTEGER NOT NULL)');
  return driver;
}

describe('createSerializedDriver', () => {
  it('commits a successful transaction and returns its value', async () => {
    const db = await setup();
    const value = await db.transaction(async (tx) => {
      await tx.run('INSERT INTO t (v) VALUES (?)', [1]);
      return 'done';
    });
    expect(value).toBe('done');
    expect(await db.all('SELECT v FROM t')).toEqual([{ v: 1 }]);
  });

  it('rolls back everything when the callback throws, and rethrows the original error', async () => {
    const db = await setup();
    const boom = new Error('boom');
    await expect(
      db.transaction(async (tx) => {
        await tx.run('INSERT INTO t (v) VALUES (?)', [1]);
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(await db.all('SELECT v FROM t')).toEqual([]);
  });

  it('makes outside queries wait until the transaction finishes', async () => {
    const db = await setup();
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));

    const txP = db.transaction(async (tx) => {
      await tx.run('INSERT INTO t (v) VALUES (1)');
      order.push('tx-insert');
      await gate;
      order.push('tx-end');
    });
    const outsideP = db.run('INSERT INTO t (v) VALUES (2)').then(() => order.push('outside'));

    await new Promise((r) => setTimeout(r, 10));
    expect(order).toEqual(['tx-insert']);
    release();
    await Promise.all([txP, outsideP]);
    expect(order).toEqual(['tx-insert', 'tx-end', 'outside']);
  });

  it('keeps working after a failed transaction', async () => {
    const db = await setup();
    await expect(db.transaction(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await db.run('INSERT INTO t (v) VALUES (3)');
    expect(await db.all('SELECT v FROM t')).toEqual([{ v: 3 }]);
  });

  it('rejects use of a transaction executor after the transaction ends', async () => {
    const db = await setup();
    let leaked: SqlExecutor | null = null;
    await db.transaction(async (tx) => {
      leaked = tx;
    });
    await expect(leaked!.run('INSERT INTO t (v) VALUES (1)')).rejects.toBeInstanceOf(TransactionClosedError);
  });

  it('enforces foreign keys on the connection', async () => {
    const { driver } = openRawTestDriver();
    const fk = await driver.get<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(fk?.foreign_keys).toBe(1);
  });
});
