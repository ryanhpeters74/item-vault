import { z } from 'zod';
import { CorruptDataError, InvalidInputError } from '@/db/errors';
import { clearLastLocation, getLastLocation, getSetting, setLastLocation, setSetting } from '@/db/settingsRepo';
import { openTestDb } from '../support/testDb';

describe('settings', () => {
  it('round-trips a validated JSON value and overwrites it', async () => {
    const db = await openTestDb();
    const S = z.strictObject({ n: z.number() });
    expect(await getSetting(db, 'k', S)).toBeNull();
    await setSetting(db, 'k', S, { n: 1 });
    await setSetting(db, 'k', S, { n: 2 });
    expect(await getSetting(db, 'k', S)).toEqual({ n: 2 });
  });

  it('refuses to write an invalid value and reports a corrupt stored one', async () => {
    const db = await openTestDb();
    const S = z.strictObject({ n: z.number() });
    await expect(setSetting(db, 'k', S, { n: 'x' } as never)).rejects.toBeInstanceOf(InvalidInputError);
    await db.run(`INSERT INTO app_settings (key, value) VALUES ('k', '{"n":"x"}')`);
    await expect(getSetting(db, 'k', S)).rejects.toBeInstanceOf(CorruptDataError);
    await db.run(`UPDATE app_settings SET value = 'not json' WHERE key = 'k'`);
    await expect(getSetting(db, 'k', S)).rejects.toBeInstanceOf(CorruptDataError);
  });
});

describe('sticky last location', () => {
  it('is empty at first, then remembers the latest room and spot, trimmed', async () => {
    const db = await openTestDb();
    expect(await getLastLocation(db)).toBeNull();
    await setLastLocation(db, { room: ' Dining Room ', spot: ' China Cabinet ' });
    expect(await getLastLocation(db)).toEqual({ room: 'Dining Room', spot: 'China Cabinet' });
    await setLastLocation(db, { room: 'Attic', spot: '  ' });
    expect(await getLastLocation(db)).toEqual({ room: 'Attic', spot: null });
  });

  it('rejects a blank room and can be cleared', async () => {
    const db = await openTestDb();
    await expect(setLastLocation(db, { room: ' ', spot: null })).rejects.toBeInstanceOf(InvalidInputError);
    await setLastLocation(db, { room: 'Den', spot: null });
    await clearLastLocation(db);
    expect(await getLastLocation(db)).toBeNull();
  });
});
