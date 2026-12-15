import type { SqlDriver } from '@/db/driver';
import { createItem } from '@/db/itemsRepo';
import { openTestDb, sampleItem } from '../support/testDb';

/** The DB rejects bad rows on its own, even if a caller bypasses the Zod layer. */

async function withItem(): Promise<{ db: SqlDriver; id: number }> {
  const db = await openTestDb();
  const { id } = await createItem(db, sampleItem());
  return { db, id };
}

const badUpdates: [string, string][] = [
  ['unknown category', `category = 'Cars'`],
  ['blank title', `title = '  '`],
  ['negative value', `confirmed_value_cents = -1`],
  ['low above high', `ai_value_low_cents = 5000, ai_value_high_cents = 100`],
  ['half a range', `ai_value_low_cents = NULL`],
  ['Assigned without a name', `disposition = 'Assigned', assigned_to = NULL`],
  ['a name without Assigned', `disposition = 'Sell', assigned_to = 'Anna'`],
  ['unknown disposition', `disposition = 'Keep'`],
  ['impossible date', `valuation_date = '2026-02-30'`],
  ['non-date', `valuation_date = 'last week'`],
  ['search terms not an array', `ai_search_terms_json = '"vase"'`],
  ['bad entry code', `entry_code = 'X-1'`],
  ['spot without a room', `location_room = NULL`],
  ['unknown confidence', `ai_confidence = 'certain'`],
];

describe('items CHECK constraints', () => {
  it.each(badUpdates)('rejects %s', async (_label, set) => {
    const { db, id } = await withItem();
    await expect(db.run(`UPDATE items SET ${set} WHERE id = ?`, [id])).rejects.toThrow(/constraint/i);
  });

  it('accepts a valid Assigned row and a valid date', async () => {
    const { db, id } = await withItem();
    await db.run(`UPDATE items SET disposition = 'Assigned', assigned_to = 'Anna', valuation_date = '2026-12-14' WHERE id = ?`, [id]);
  });

  it('rejects a duplicate entry code', async () => {
    const db = await openTestDb();
    await createItem(db, sampleItem());
    const b = await createItem(db, sampleItem());
    await expect(db.run(`UPDATE items SET entry_code = 'P-001' WHERE id = ?`, [b.id])).rejects.toThrow(/UNIQUE/);
  });

  it('rejects an unknown photo slot and a bad rotation', async () => {
    const { db, id } = await withItem();
    await expect(db.run(`UPDATE item_photos SET slot = 'side' WHERE item_id = ?`, [id])).rejects.toThrow(/constraint/i);
    await expect(db.run(`UPDATE item_photos SET rotation = 45 WHERE item_id = ?`, [id])).rejects.toThrow(/constraint/i);
  });

  it('rejects photos for a missing item (foreign keys are on)', async () => {
    const db = await openTestDb();
    await expect(
      db.run(
        `INSERT INTO item_photos (item_id, position, slot, original_path, processed_path, width, height)
         VALUES (42, 0, 'overall', 'a', 'b', 1, 1)`,
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});
