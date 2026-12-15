import { createItem, deleteItem, updateItem } from '@/db/itemsRepo';
import { buildFtsQuery, searchItems } from '@/db/search';
import { openTestDb, sampleItem } from '../support/testDb';

describe('buildFtsQuery', () => {
  it('quotes and prefix-matches each word', () => {
    expect(buildFtsQuery('blue vase')).toBe('"blue"* "vase"*');
  });

  it('neutralizes FTS5 syntax', () => {
    expect(buildFtsQuery('title:"x" OR (NEAR y) NOT -z*')).toBe('"title"* "x"* "OR"* "NEAR"* "y"* "NOT"* "z"*');
  });

  it('returns null when nothing searchable remains', () => {
    expect(buildFtsQuery('  "*()-:  ')).toBeNull();
  });
});

async function seeded() {
  const db = await openTestDb();
  const plate = await createItem(db, sampleItem());
  const clock = await createItem(
    db,
    sampleItem({
      title: 'Mantel clock',
      category: 'Collectibles',
      description: 'Black slate mantel clock with brass dial.',
      materials: 'Slate, brass',
      eraOrStyle: 'Edwardian',
      makerMarks: 'Seth Thomas, serial 48213',
      conditionNotes: null,
      locationRoom: 'Living Room',
      locationSpot: 'Fireplace mantel',
      provenance: 'From Grandpa Joe’s office in Zürich.',
      aiSearchTerms: ['Seth Thomas slate mantel clock sold', 'adamantine mantel clock'],
      disposition: 'Assigned',
      assignedTo: 'Michael',
      photos: [],
      uncertainSpans: [],
    }),
  );
  return { db, plate, clock };
}

describe('searchItems', () => {
  it('finds items by title, marks, serials, provenance, location and search terms', async () => {
    const { db, plate, clock } = await seeded();
    const ids = async (q: string) => (await searchItems(db, q)).map((i) => i.id);
    expect(await ids('limoges')).toEqual([plate.id]);
    expect(await ids('48213')).toEqual([clock.id]);
    expect(await ids('grandma ruth')).toEqual([plate.id]);
    expect(await ids('fireplace')).toEqual([clock.id]);
    expect(await ids('adamantine')).toEqual([clock.id]);
    expect(await ids('michael')).toEqual([clock.id]);
    expect(await ids('dragon')).toEqual([]);
  });

  it('finds an item by its entry code', async () => {
    const { db, clock } = await seeded();
    expect((await searchItems(db, 'P-002'))[0]?.id).toBe(clock.id);
  });

  it('stems, prefix-matches and ignores accents', async () => {
    const { db, plate, clock } = await seeded();
    expect((await searchItems(db, 'clocks')).map((i) => i.id)).toEqual([clock.id]);
    expect((await searchItems(db, 'porcel')).map((i) => i.id)).toEqual([plate.id]);
    expect((await searchItems(db, 'zurich')).map((i) => i.id)).toEqual([clock.id]);
  });

  it('ranks title matches above description matches', async () => {
    const db = await openTestDb();
    const inDescription = await createItem(db, sampleItem({ title: 'Side table', description: 'Holds a lamp' }));
    const inTitle = await createItem(db, sampleItem({ title: 'Brass lamp', description: 'Desk light' }));
    expect((await searchItems(db, 'lamp')).map((i) => i.id)).toEqual([inTitle.id, inDescription.id]);
  });

  it('combines text with room, category and disposition filters', async () => {
    const { db, plate } = await seeded();
    expect((await searchItems(db, 'grandma grandpa')).length).toBe(0);
    expect((await searchItems(db, 'gift', { category: 'Glassware/China' })).map((i) => i.id)).toEqual([plate.id]);
    expect(await searchItems(db, 'gift', { category: 'Jewelry' })).toEqual([]);
    expect(await searchItems(db, 'clock', { room: 'dining room' })).toEqual([]);
    expect((await searchItems(db, 'clock', { disposition: 'Assigned' })).length).toBe(1);
  });

  it('keeps the index current on update and delete', async () => {
    const { db, plate, clock } = await seeded();
    await updateItem(db, plate.id, sampleItem({ title: 'Wedgwood jasperware bowl', aiSearchTerms: ['jasperware bowl'] }));
    expect(await searchItems(db, 'haviland')).toEqual([]);
    expect((await searchItems(db, 'jasperware')).map((i) => i.id)).toEqual([plate.id]);
    await deleteItem(db, clock.id);
    expect(await searchItems(db, 'clock')).toEqual([]);
  });

  it('treats operator-looking input as plain words instead of failing', async () => {
    const { db } = await seeded();
    await expect(searchItems(db, 'clock" OR title:*')).resolves.toBeDefined();
  });
});
