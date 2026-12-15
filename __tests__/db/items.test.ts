import { CorruptDataError, InvalidInputError, NotFoundError } from '@/db/errors';
import {
  createItem,
  deleteItem,
  getItem,
  getItemByCode,
  listItems,
  listRooms,
  updateItem,
} from '@/db/itemsRepo';
import { openTestDb, sampleItem } from '../support/testDb';

describe('entry codes', () => {
  it('issues P-001, P-002, ... in order', async () => {
    const db = await openTestDb();
    const a = await createItem(db, sampleItem());
    const b = await createItem(db, sampleItem({ title: 'Second' }));
    expect([a.entryCode, b.entryCode]).toEqual(['P-001', 'P-002']);
  });

  it('never reuses the code of a deleted item', async () => {
    const db = await openTestDb();
    await createItem(db, sampleItem());
    const b = await createItem(db, sampleItem());
    await deleteItem(db, b.id);
    const c = await createItem(db, sampleItem());
    expect(c.entryCode).toBe('P-003');
  });

  it('gives each of many concurrent creates a distinct code', async () => {
    const db = await openTestDb();
    const items = await Promise.all(Array.from({ length: 20 }, (_, i) => createItem(db, sampleItem({ title: `#${i}` }))));
    const codes = new Set(items.map((i) => i.entryCode));
    expect(codes.size).toBe(20);
    expect(codes.has('P-020')).toBe(true);
  });

  it('gives the number back when the insert fails', async () => {
    const db = await openTestDb();
    // Valid input that fails mid-transaction (after the counter was bumped).
    await db.run('UPDATE entry_counter SET last_number = 4');
    await db.exec(`CREATE TRIGGER fail_once BEFORE INSERT ON item_photos BEGIN SELECT RAISE(ABORT, 'disk full'); END;`);
    await expect(createItem(db, sampleItem())).rejects.toThrow('disk full');
    await db.exec('DROP TRIGGER fail_once');
    expect((await createItem(db, sampleItem())).entryCode).toBe('P-005');
    expect(await db.get('SELECT COUNT(*) AS n FROM items')).toEqual({ n: 1 });
  });

  it('grows past three digits', async () => {
    const db = await openTestDb();
    await db.run('UPDATE entry_counter SET last_number = 999');
    expect((await createItem(db, sampleItem())).entryCode).toBe('P-1000');
  });

  it('finds an item by its label code, case-insensitively', async () => {
    const db = await openTestDb();
    const a = await createItem(db, sampleItem());
    expect((await getItemByCode(db, ' p-001 '))?.id).toBe(a.id);
    expect(await getItemByCode(db, 'P-404')).toBeNull();
  });
});

describe('item CRUD', () => {
  it('round-trips every field, photo and span', async () => {
    const db = await openTestDb();
    const input = sampleItem();
    const created = await createItem(db, input);
    const loaded = await getItem(db, created.id);
    expect(loaded).toEqual(created);
    const { id, uuid, entryCode, createdAt, updatedAt, photos, uncertainSpans, ...fields } = loaded!;
    expect(fields).toEqual(Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'photos' && k !== 'uncertainSpans')));
    expect(photos.map(({ id: _id, ...p }) => p)).toEqual(input.photos);
    expect(uncertainSpans.map(({ id: _id, ...s }) => s)).toEqual(input.uncertainSpans);
    expect([id, uuid, entryCode, createdAt, updatedAt].every(Boolean)).toBe(true);
  });

  it('stores blank text as null and trims names', async () => {
    const db = await openTestDb();
    const item = await createItem(
      db,
      sampleItem({ description: '   ', locationRoom: ' Den ', locationSpot: '', disposition: 'Assigned', assignedTo: ' Anna ' }),
    );
    expect(item.description).toBeNull();
    expect(item.locationRoom).toBe('Den');
    expect(item.locationSpot).toBeNull();
    expect(item.assignedTo).toBe('Anna');
  });

  it('rejects invalid input before any SQL runs', async () => {
    const db = await openTestDb();
    await expect(createItem(db, sampleItem({ title: ' ' }))).rejects.toBeInstanceOf(InvalidInputError);
    await expect(createItem(db, sampleItem({ disposition: 'Assigned', assignedTo: null }))).rejects.toThrow(
      /Assigned items need a name/,
    );
    expect(await db.get('SELECT last_number FROM entry_counter')).toEqual({ last_number: 0 });
  });

  it('updates fields, replaces photos and spans, and keeps the entry code', async () => {
    const db = await openTestDb();
    const created = await createItem(db, sampleItem());
    await new Promise((r) => setTimeout(r, 5));
    const updated = await updateItem(
      db,
      created.id,
      sampleItem({
        title: 'Haviland plate (verified)',
        status: 'verified',
        confirmedValueCents: 2500,
        valuationDate: '2026-12-01',
        disposition: 'Sell',
        photos: [sampleItem().photos[0]!],
        uncertainSpans: [],
      }),
    );
    expect(updated.entryCode).toBe(created.entryCode);
    expect(updated.title).toBe('Haviland plate (verified)');
    expect(updated.confirmedValueCents).toBe(2500);
    expect(updated.photos).toHaveLength(1);
    expect(updated.uncertainSpans).toEqual([]);
    expect(updated.updatedAt > created.updatedAt).toBe(true);
  });

  it('throws NotFoundError when updating or deleting a missing item', async () => {
    const db = await openTestDb();
    await expect(updateItem(db, 99, sampleItem())).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteItem(db, 99)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rolls back the whole update when a child insert fails', async () => {
    const db = await openTestDb();
    const created = await createItem(db, sampleItem());
    await db.exec(`CREATE TRIGGER boom BEFORE INSERT ON uncertain_spans BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    await expect(updateItem(db, created.id, sampleItem({ title: 'Changed', photos: [] }))).rejects.toThrow('boom');
    expect(await getItem(db, created.id)).toEqual(created);
  });

  it('deletes an item with its photos and spans and returns the photo paths', async () => {
    const db = await openTestDb();
    const created = await createItem(db, sampleItem());
    const paths = await deleteItem(db, created.id);
    expect(paths).toEqual(
      sampleItem().photos.map((p) => ({ originalPath: p.originalPath, processedPath: p.processedPath })),
    );
    expect(await getItem(db, created.id)).toBeNull();
    expect(await db.get('SELECT COUNT(*) AS n FROM item_photos')).toEqual({ n: 0 });
    expect(await db.get('SELECT COUNT(*) AS n FROM uncertain_spans')).toEqual({ n: 0 });
  });

  it('reports a stored value that no longer matches the schema instead of hiding it', async () => {
    const db = await openTestDb();
    const created = await createItem(db, sampleItem());
    await db.run(`UPDATE items SET ai_search_terms_json = '[1, 2]' WHERE id = ?`, [created.id]);
    await expect(getItem(db, created.id)).rejects.toBeInstanceOf(CorruptDataError);
  });
});

describe('listItems and listRooms', () => {
  it('lists newest first with the first photo as thumbnail, and filters', async () => {
    const db = await openTestDb();
    const plate = await createItem(db, sampleItem());
    await new Promise((r) => setTimeout(r, 5));
    const ring = await createItem(
      db,
      sampleItem({
        title: 'Gold ring',
        category: 'Jewelry',
        locationRoom: 'master bedroom',
        locationSpot: null,
        disposition: 'Assigned',
        assignedTo: 'Anna',
        photos: [],
      }),
    );

    const all = await listItems(db);
    expect(all.map((i) => i.entryCode)).toEqual([ring.entryCode, plate.entryCode]);
    expect(all[1]!.thumbnailPath).toBe('photos/a/overall-0.jpg');
    expect(all[0]!.thumbnailPath).toBeNull();

    expect((await listItems(db, { category: 'Jewelry' })).map((i) => i.id)).toEqual([ring.id]);
    expect((await listItems(db, { disposition: 'Assigned' })).map((i) => i.id)).toEqual([ring.id]);
    expect((await listItems(db, { room: 'DINING ROOM' })).map((i) => i.id)).toEqual([plate.id]);
    expect(await listItems(db, { room: 'Garage' })).toEqual([]);
  });

  it('lists each room once, ignoring case', async () => {
    const db = await openTestDb();
    await createItem(db, sampleItem({ locationRoom: 'Dining Room' }));
    await createItem(db, sampleItem({ locationRoom: 'dining room' }));
    await createItem(db, sampleItem({ locationRoom: 'Attic', locationSpot: null }));
    await createItem(db, sampleItem({ locationRoom: null, locationSpot: null }));
    const rooms = await listRooms(db);
    expect(rooms).toHaveLength(2);
    expect(rooms[0]).toBe('Attic');
    expect(rooms[1]!.toLowerCase()).toBe('dining room');
  });
});
