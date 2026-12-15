import { migrate, MigrationError } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { openRawTestDriver } from '../support/testDb';

describe('migrate', () => {
  it('applies all migrations to a fresh database and sets user_version', async () => {
    const { driver } = openRawTestDriver();
    expect(await migrate(driver)).toEqual({ from: 0, to: MIGRATIONS.length });
    const v = await driver.get<{ user_version: number }>('PRAGMA user_version');
    expect(v?.user_version).toBe(MIGRATIONS.length);
  });

  it('is idempotent', async () => {
    const { driver } = openRawTestDriver();
    await migrate(driver);
    expect(await migrate(driver)).toEqual({ from: MIGRATIONS.length, to: MIGRATIONS.length });
  });

  it('creates every table, the FTS5 table and the triggers', async () => {
    const { driver } = openRawTestDriver();
    await migrate(driver);
    const objects = await driver.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'trigger') ORDER BY name",
    );
    const names = objects.map((o) => o.name);
    for (const t of [
      'entry_counter',
      'items',
      'item_photos',
      'uncertain_spans',
      'extraction_runs',
      'app_settings',
      'items_fts',
      'items_fts_ai',
      'items_fts_au',
      'items_fts_ad',
    ]) {
      expect(names).toContain(t);
    }
    const fts = await driver.get<{ sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'items_fts'");
    expect(fts?.sql).toMatch(/USING fts5/i);
  });

  it('starts the entry counter at zero', async () => {
    const { driver } = openRawTestDriver();
    await migrate(driver);
    expect(await driver.all('SELECT * FROM entry_counter')).toEqual([{ id: 1, last_number: 0 }]);
  });

  it('refuses a database from a newer app version', async () => {
    const { driver } = openRawTestDriver();
    await driver.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    await expect(migrate(driver)).rejects.toThrow(MigrationError);
  });

  it('rolls back a failing migration completely and leaves user_version unchanged', async () => {
    const { driver } = openRawTestDriver();
    const broken = [{ version: 1, name: 'broken', sql: 'CREATE TABLE ok (x); CREATE TABLE nope (' }];
    await expect(migrate(driver, broken)).rejects.toThrow(/Migration 1 \(broken\) failed/);
    const v = await driver.get<{ user_version: number }>('PRAGMA user_version');
    expect(v?.user_version).toBe(0);
    expect(await driver.get("SELECT name FROM sqlite_master WHERE name = 'ok'")).toBeNull();
  });

  it('rejects an out-of-order migration list', async () => {
    const { driver } = openRawTestDriver();
    await expect(migrate(driver, [{ version: 2, name: 'x', sql: '' }])).rejects.toThrow(/out of order/);
  });
});
