import type { SqlDriver } from '@/db/driver';
import { createItem, deleteItem, getItem, getLastEntryNumber, listAssignees, listItems } from '@/db/itemsRepo';
import type { Item } from '@/db/types';
import {
  backupToJson,
  buildBackup,
  centsToDollars,
  csvField,
  groupByRoom,
  itemsToCsv,
  itemsToHtml,
  itemToInput,
  UTF8_BOM,
} from '@/export/formatters';
import { describeView, isWholeCatalog, viewFromParams, viewToParams } from '@/export/view';
import { BackupSchema } from '@/schemas/backup';
import type { ItemInput } from '@/schemas/item';
import { openTestDb, sampleItem } from '../support/testDb';

async function make(db: SqlDriver, overrides: Partial<ItemInput> = {}): Promise<Item> {
  const created = await createItem(db, sampleItem(overrides));
  return (await getItem(db, created.id))!;
}

let db: SqlDriver;
beforeEach(async () => {
  db = await openTestDb();
});

describe('CSV', () => {
  it('escapes fields per RFC 4180', () => {
    expect(csvField(null)).toBe('');
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a, b')).toBe('"a, b"');
    expect(csvField('12" tall')).toBe('"12"" tall"');
    expect(csvField('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(csvField('cr\rhere')).toBe('"cr\rhere"');
  });

  it('formats cents as plain dollars', () => {
    expect(centsToDollars(null)).toBe('');
    expect(centsToDollars(0)).toBe('0.00');
    expect(centsToDollars(5)).toBe('0.05');
    expect(centsToDollars(125050)).toBe('1250.50');
  });

  it('writes a BOM, CRLF records, the agreed columns and one row per item in label order', async () => {
    const plate = await make(db);
    const spoon = await make(db, {
      title: 'Spoon, "sterling"',
      makerMarks: 'Lion passant, anchor',
      locationRoom: null,
      locationSpot: null,
      aiValueLowCents: null,
      aiValueHighCents: null,
      confirmedValueCents: 8550,
      valuationDate: '2026-12-01',
      disposition: 'Assigned',
      assignedTo: 'Anna',
      uncertainSpans: [],
      status: 'verified',
    });
    const csv = itemsToCsv([spoon, plate]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    const [header, first, second, rest] = csv.slice(1).split('\r\n');
    expect(header).toBe(
      'entry_code,title,category,location_room,location_spot,maker_marks,condition_notes,ai_value_low,ai_value_high,' +
        'confirmed_value,valuation_date,disposition,assigned_to,provenance,status',
    );
    // The provenance newline stays inside a quoted field (split on CRLF only, so LF survives).
    expect(first).toBe(
      'P-001,Haviland Limoges dinner plate,Glassware/China,Dining Room,China Cabinet,H & Co. Limoges France (green underglaze),' +
        'Light wear to gilt rim,15.00,40.00,,,Undecided,,"Wedding gift to Grandma Ruth in 1946.\nService for 12.",needs_review',
    );
    expect(second).toBe(
      'P-002,"Spoon, ""sterling""",Glassware/China,,,"Lion passant, anchor",Light wear to gilt rim,,,85.50,2026-12-01,Assigned,Anna,' +
        '"Wedding gift to Grandma Ruth in 1946.\nService for 12.",verified',
    );
    expect(rest).toBe('');
  });
});

describe('JSON backup', () => {
  it('conforms to BackupSchema and round-trips every item field', async () => {
    const a = await make(db);
    const b = await make(db, { title: 'Doomed' });
    const c = await make(db, { disposition: 'Assigned', assignedTo: 'Ben', confirmedValueCents: 100, valuationDate: '2026-11-30' });
    await deleteItem(db, b.id);
    const backup = buildBackup([c, a], {
      exportedAt: '2026-12-15T10:00:00.000Z',
      lastEntryNumber: await getLastEntryNumber(db),
      lastLocation: { room: 'Attic', spot: null },
    });
    const parsed = BackupSchema.parse(JSON.parse(backupToJson(backup)));
    expect(parsed.lastEntryNumber).toBe(3); // the deleted P-002 stays retired
    expect(parsed.items.map((i) => i.entryCode)).toEqual(['P-001', 'P-003']);
    expect(parsed.items[1]).toEqual({
      uuid: c.uuid,
      entryCode: 'P-003',
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      item: itemToInput(c),
    });
    expect(parsed.items[0]!.item.makerMarks).toBe('H & Co. Limoges France (green underglaze)');
    expect(parsed.items[0]!.item.photos[1]!.crop).toEqual({ x: 0.1, y: 0.1, width: 0.8, height: 0.5 });
  });

  it('refuses to write a backup that would reuse a label code', async () => {
    const a = await make(db);
    expect(() => buildBackup([a], { exportedAt: '2026-12-15T10:00:00.000Z', lastEntryNumber: 0, lastLocation: null })).toThrow(
      /above lastEntryNumber/,
    );
  });
});

describe('PDF HTML', () => {
  it('groups by room (case-insensitive, unplaced last) with the catalog total rules', async () => {
    const items = [
      await make(db, { locationRoom: 'kitchen', confirmedValueCents: 2500, valuationDate: null }),
      await make(db, { locationRoom: null, locationSpot: null }),
      await make(db, { locationRoom: 'Attic', aiValueLowCents: null, aiValueHighCents: null }),
      await make(db, { locationRoom: 'Kitchen' }),
    ];
    const groups = groupByRoom(items);
    expect(groups.map((g) => [g.room, g.items.map((i) => i.entryCode)])).toEqual([
      ['Attic', ['P-003']],
      ['kitchen', ['P-001', 'P-004']],
      [null, ['P-002']],
    ]);
    expect(groups[1]!.totals).toMatchObject({ lowCents: 4000, highCents: 6500, confirmedCents: 2500, unvaluedCount: 0 });

    const html = itemsToHtml(items, { title: 'Catalog', subtitle: null, generatedOn: '2026-12-15', thumbnails: new Map() });
    expect(html.indexOf('<h2>Attic</h2>')).toBeLessThan(html.indexOf('<h2>kitchen</h2>'));
    expect(html.indexOf('<h2>kitchen</h2>')).toBeLessThan(html.indexOf('<h2>No room recorded</h2>'));
    expect(html).toContain('4 items · est. $55–$105 · confirmed $25 (1 item) · 1 unvalued');
    expect(html).toContain('2 items · est. $40–$65 · confirmed $25 (1 item)');
  });

  it('embeds thumbnails as data URIs, shows maker’s marks and escapes text', async () => {
    const withPhoto = await make(db, { title: '<b>Clock</b> & "case"', makerMarks: 'Seth Thomas\nNo. 2' });
    const lost = await make(db);
    const noPhotos = await make(db, { photos: [] });
    const thumb = 'data:image/jpeg;base64,/9j/AAAA';
    const html = itemsToHtml([withPhoto, lost, noPhotos], {
      title: 'Catalog',
      subtitle: 'Room: Dining Room',
      generatedOn: '2026-12-15',
      thumbnails: new Map([[withPhoto.id, thumb]]),
    });
    expect(html).toContain(`<img class="thumb" src="${thumb}"`);
    expect(html).not.toMatch(/file:|photos\//);
    expect(html).toContain('Photo unavailable');
    expect(html).toContain('No photo');
    expect(html).toContain('&lt;b&gt;Clock&lt;/b&gt; &amp; &quot;case&quot;');
    expect(html).toContain('<span class="label">Maker’s marks:</span> Seth Thomas<br>No. 2');
    expect(html).toContain('Room: Dining Room');
    expect(html).toContain('Needs review');
  });
});

describe('catalog view', () => {
  it('round-trips through route params and drops anything malformed', () => {
    const view = {
      query: 'clock',
      filters: { room: 'Attic', category: 'Tools' as const, disposition: 'Assigned' as const, assignedTo: 'Anna', needsReview: true },
    };
    expect(viewFromParams(viewToParams(view))).toEqual(view);
    expect(viewFromParams({ category: 'Spaceships', disposition: 'keep', room: ' ', needsReview: 'yes', q: '  ' })).toEqual({
      query: '',
      filters: {},
    });
    expect(isWholeCatalog(viewFromParams({}))).toBe(true);
    expect(describeView(view)).toBe('Room: Attic · Category: Tools · Assigned to Anna · Disposition: Assigned · Needs review · Search: “clock”');
  });

  it('filters by assigned person, case-insensitively, and lists the people', async () => {
    await make(db, { disposition: 'Assigned', assignedTo: 'Anna' });
    await make(db, { disposition: 'Assigned', assignedTo: 'anna' });
    await make(db, { disposition: 'Assigned', assignedTo: 'Ben' });
    await make(db);
    expect(await listItems(db, { assignedTo: 'ANNA' })).toHaveLength(2);
    expect(await listAssignees(db)).toEqual(['Anna', 'Ben']);
  });
});
