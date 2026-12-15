import type { SqlDriver } from '@/db/driver';
import { createItem, listItems } from '@/db/itemsRepo';
import { searchItems } from '@/db/search';
import { ebaySoldSearchUrl } from '@/lib/links';
import { valueTotals } from '@/lib/totals';
import { openTestDb, sampleItem } from '../support/testDb';

const open = { field: 'maker_marks', rawGuess: 'B&Co?', reason: 'worn', resolved: false };
const done = { ...open, resolved: true };

describe('needs-review filter', () => {
  let db: SqlDriver;
  beforeEach(async () => {
    db = await openTestDb();
    // Flagged but no doubts left; doubts open though verified; fully verified.
    await createItem(db, sampleItem({ title: 'Flagged clock', status: 'needs_review', uncertainSpans: [] }));
    await createItem(db, sampleItem({ title: 'Doubtful clock', status: 'verified', uncertainSpans: [open, done, open] }));
    await createItem(db, sampleItem({ title: 'Settled clock', status: 'verified', uncertainSpans: [done] }));
  });

  const titles = (items: { title: string }[]) => items.map((i) => i.title).sort();

  it('lists items flagged for review or with any unresolved doubt', async () => {
    expect(titles(await listItems(db, { needsReview: true }))).toEqual(['Doubtful clock', 'Flagged clock']);
    expect(await listItems(db)).toHaveLength(3);
  });

  it('counts open doubts per row', async () => {
    const byTitle = Object.fromEntries((await listItems(db)).map((i) => [i.title, i]));
    expect(byTitle['Doubtful clock']).toMatchObject({ openSpans: 2, needsReview: true });
    expect(byTitle['Flagged clock']).toMatchObject({ openSpans: 0, needsReview: true });
    expect(byTitle['Settled clock']).toMatchObject({ openSpans: 0, needsReview: false });
  });

  it('combines with search and the other filters', async () => {
    expect(titles(await searchItems(db, 'clock', { needsReview: true }))).toEqual(['Doubtful clock', 'Flagged clock']);
    expect(await listItems(db, { needsReview: true, disposition: 'Donate' })).toEqual([]);
    const room = sampleItem().locationRoom!;
    expect(await listItems(db, { needsReview: true, room: room.toUpperCase() })).toHaveLength(2);
  });
});

describe('valueTotals', () => {
  it('uses a confirmed value in place of the AI range and counts unvalued items', () => {
    const t = valueTotals([
      { aiValueLowCents: 1000, aiValueHighCents: 3000, confirmedValueCents: null },
      { aiValueLowCents: 1000, aiValueHighCents: 3000, confirmedValueCents: 2500 },
      { aiValueLowCents: null, aiValueHighCents: null, confirmedValueCents: null },
    ]);
    expect(t).toEqual({
      count: 3,
      confirmedCents: 2500,
      confirmedCount: 1,
      lowCents: 3500,
      highCents: 5500,
      unvaluedCount: 1,
    });
  });
});

describe('ebaySoldSearchUrl', () => {
  it('searches sold, completed listings with the query encoded', () => {
    expect(ebaySoldSearchUrl('  Gorham  sterling & co ')).toBe(
      'https://www.ebay.com/sch/i.html?_nkw=Gorham%20sterling%20%26%20co&LH_Sold=1&LH_Complete=1',
    );
  });
});
