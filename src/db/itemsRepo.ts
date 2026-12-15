import { formatEntryCode } from '@/schemas/common';
import { ItemInputSchema, type ItemInput } from '@/schemas/item';
import { newUuid } from '@/lib/ids';
import type { SqlDriver, SqlExecutor } from './driver';
import { CorruptDataError, NotFoundError, parseOrThrow } from './errors';
import {
  filterSql,
  SUMMARY_COLUMNS,
  toItem,
  toItemSummary,
  type ItemRow,
  type PhotoRow,
  type SpanRow,
  type SummaryRow,
} from './rows';
import type { Item, ItemFilters, ItemSummary } from './types';

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

/** Empty or whitespace-only text is stored as NULL, so "no value" has one representation. */
function text(v: string | null): string | null {
  return v !== null && /\S/.test(v) ? v : null;
}

/** Column values in the order of ITEM_COLUMNS. */
function itemValues(input: ItemInput) {
  return [
    input.title.trim(),
    input.category,
    text(input.description),
    text(input.materials),
    text(input.eraOrStyle),
    text(input.makerMarks),
    text(input.conditionNotes),
    text(input.locationRoom)?.trim() ?? null,
    text(input.locationSpot)?.trim() ?? null,
    text(input.provenance),
    input.aiValueLowCents,
    input.aiValueHighCents,
    JSON.stringify(input.aiSearchTerms),
    input.aiConfidence,
    input.confirmedValueCents,
    input.valuationDate,
    input.disposition,
    input.disposition === 'Assigned' ? (input.assignedTo?.trim() ?? null) : null,
    input.status,
  ];
}

const ITEM_COLUMNS = [
  'title',
  'category',
  'description',
  'materials',
  'era_or_style',
  'maker_marks',
  'condition_notes',
  'location_room',
  'location_spot',
  'provenance',
  'ai_value_low_cents',
  'ai_value_high_cents',
  'ai_search_terms_json',
  'ai_confidence',
  'confirmed_value_cents',
  'valuation_date',
  'disposition',
  'assigned_to',
  'status',
] as const;

/** Issues the next entry code. Call inside a transaction so a failed insert gives the number back. */
async function nextEntryCode(tx: SqlExecutor): Promise<string> {
  await tx.run('UPDATE entry_counter SET last_number = last_number + 1 WHERE id = 1');
  const row = await tx.get<{ last_number: number }>('SELECT last_number FROM entry_counter WHERE id = 1');
  if (!row) throw new CorruptDataError('entry_counter row is missing');
  return formatEntryCode(row.last_number);
}

/** Replaces an item's photos and uncertain spans. Call inside a transaction. */
async function writeChildren(tx: SqlExecutor, itemId: number, input: ItemInput): Promise<void> {
  await tx.run('DELETE FROM item_photos WHERE item_id = ?', [itemId]);
  await tx.run('DELETE FROM uncertain_spans WHERE item_id = ?', [itemId]);
  for (const [i, p] of input.photos.entries()) {
    await tx.run(
      `INSERT INTO item_photos
         (item_id, position, slot, original_path, processed_path, width, height, rotation, crop_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemId,
        i,
        p.slot,
        p.originalPath,
        p.processedPath,
        p.width,
        p.height,
        p.rotation,
        p.crop === null ? null : JSON.stringify(p.crop),
      ],
    );
  }
  for (const [i, s] of input.uncertainSpans.entries()) {
    await tx.run(
      `INSERT INTO uncertain_spans (item_id, position, field, raw_guess, reason, resolved)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [itemId, i, s.field, s.rawGuess, s.reason, s.resolved ? 1 : 0],
    );
  }
}

async function loadItem(ex: SqlExecutor, where: 'id' | 'entry_code', key: number | string): Promise<Item | null> {
  const row = await ex.get<ItemRow>(`SELECT * FROM items WHERE ${where} = ?`, [key]);
  if (!row) return null;
  const photos = await ex.all<PhotoRow>('SELECT * FROM item_photos WHERE item_id = ? ORDER BY position', [row.id]);
  const spans = await ex.all<SpanRow>('SELECT * FROM uncertain_spans WHERE item_id = ? ORDER BY position', [row.id]);
  return toItem(row, photos, spans);
}

export function getItem(ex: SqlExecutor, id: number): Promise<Item | null> {
  return loadItem(ex, 'id', id);
}

/** Look up by the code on the physical label, e.g. "P-007". */
export function getItemByCode(ex: SqlExecutor, entryCode: string): Promise<Item | null> {
  return loadItem(ex, 'entry_code', entryCode.trim().toUpperCase());
}

/**
 * Validates, assigns the next entry code and saves the item with its photos and spans, atomically.
 * extractionRunIds: the identification attempts made for this capture, linked to the new item.
 * Each must exist and be unlinked, or nothing is saved.
 */
export async function createItem(
  db: SqlDriver,
  input: ItemInput,
  { extractionRunIds = [] }: { extractionRunIds?: readonly number[] } = {},
): Promise<Item> {
  const valid = parseOrThrow('item', ItemInputSchema, input);
  return db.transaction(async (tx) => {
    const entryCode = await nextEntryCode(tx);
    const { lastInsertRowId: id } = await tx.run(
      `INSERT INTO items (uuid, entry_code, ${ITEM_COLUMNS.join(', ')})
       VALUES (?, ?, ${ITEM_COLUMNS.map(() => '?').join(', ')})`,
      [newUuid(), entryCode, ...itemValues(valid)],
    );
    await writeChildren(tx, id, valid);
    for (const runId of new Set(extractionRunIds)) {
      const { changes } = await tx.run('UPDATE extraction_runs SET item_id = ? WHERE id = ? AND item_id IS NULL', [
        id,
        runId,
      ]);
      if (changes === 0) throw new NotFoundError('unlinked extraction run', runId);
    }
    const item = await loadItem(tx, 'id', id);
    if (!item) throw new CorruptDataError(`items ${id} vanished during create`);
    return item;
  });
}

/** Replaces every field, photo and span of an item. The entry code never changes. */
export async function updateItem(db: SqlDriver, id: number, input: ItemInput): Promise<Item> {
  const valid = parseOrThrow('item', ItemInputSchema, input);
  return db.transaction(async (tx) => {
    const { changes } = await tx.run(
      `UPDATE items SET ${ITEM_COLUMNS.map((c) => `${c} = ?`).join(', ')}, updated_at = ${NOW}
       WHERE id = ?`,
      [...itemValues(valid), id],
    );
    if (changes === 0) throw new NotFoundError('item', id);
    await writeChildren(tx, id, valid);
    const item = await loadItem(tx, 'id', id);
    if (!item) throw new CorruptDataError(`items ${id} vanished during update`);
    return item;
  });
}

/**
 * Deletes an item (photos and spans cascade). Returns the photo paths it referenced so the
 * caller can remove the files. Its entry code is retired, not reused.
 */
export async function deleteItem(db: SqlDriver, id: number): Promise<{ originalPath: string; processedPath: string }[]> {
  return db.transaction(async (tx) => {
    const photos = await tx.all<{ original_path: string; processed_path: string }>(
      'SELECT original_path, processed_path FROM item_photos WHERE item_id = ? ORDER BY position',
      [id],
    );
    const { changes } = await tx.run('DELETE FROM items WHERE id = ?', [id]);
    if (changes === 0) throw new NotFoundError('item', id);
    return photos.map((p) => ({ originalPath: p.original_path, processedPath: p.processed_path }));
  });
}

/** Catalog list, most recently changed first. */
export async function listItems(ex: SqlExecutor, filters: ItemFilters = {}): Promise<ItemSummary[]> {
  const f = filterSql(filters);
  const rows = await ex.all<SummaryRow>(
    `SELECT ${SUMMARY_COLUMNS} FROM items i WHERE 1 = 1${f.sql} ORDER BY i.updated_at DESC, i.id DESC`,
    f.params,
  );
  return rows.map(toItemSummary);
}

/** Distinct rooms in use (case-insensitive), for suggestions and the room filter. */
export async function listRooms(ex: SqlExecutor): Promise<string[]> {
  const rows = await ex.all<{ room: string }>(
    `SELECT MIN(location_room) AS room FROM items
     WHERE location_room IS NOT NULL
     GROUP BY location_room COLLATE NOCASE
     ORDER BY room COLLATE NOCASE`,
  );
  return rows.map((r) => r.room);
}

/** Distinct people items are assigned to (case-insensitive), for the assigned-to filter. */
export async function listAssignees(ex: SqlExecutor): Promise<string[]> {
  const rows = await ex.all<{ name: string }>(
    `SELECT MIN(assigned_to) AS name FROM items
     WHERE assigned_to IS NOT NULL
     GROUP BY assigned_to COLLATE NOCASE
     ORDER BY name COLLATE NOCASE`,
  );
  return rows.map((r) => r.name);
}

/** Highest entry number ever issued (deleted items included); 0 before the first item. */
export async function getLastEntryNumber(ex: SqlExecutor): Promise<number> {
  const row = await ex.get<{ last_number: number }>('SELECT last_number FROM entry_counter WHERE id = 1');
  if (!row) throw new CorruptDataError('entry_counter row is missing');
  return row.last_number;
}
