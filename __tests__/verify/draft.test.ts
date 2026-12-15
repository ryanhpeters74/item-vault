import { createItem } from '@/db/itemsRepo';
import { centsToInput, formatUsd, formatUsdRange, parseDollars } from '@/lib/money';
import { ItemInputSchema } from '@/schemas/item';
import {
  draftFromExtraction,
  draftFromItem,
  draftReducer,
  emptyDraft,
  openSpanCount,
  openSpansFor,
  spanTarget,
  todayIso,
  toItemInput,
  type ItemDraft,
} from '@/verify/draft';
import { sampleExtraction } from '../support/fixtures';
import { openTestDb, sampleItem } from '../support/testDb';

const photos = sampleItem().photos;
const location = { room: 'Dining Room', spot: 'China Cabinet' };

describe('money', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['40', 4000],
    ['$1,250', 125000],
    ['1250.5', 125050],
    ['0.99', 99],
    ['12.', 1200],
  ])('parses %j', (text, cents) => {
    expect(parseDollars(text)).toEqual({ ok: true, cents });
  });

  it.each(['-5', '1.999', 'abc', '1,25', '12,3456', '$'])('rejects %j', (text) => {
    expect(parseDollars(text).ok).toBe(false);
  });

  it('formats for editing and display', () => {
    expect(centsToInput(null)).toBe('');
    expect(centsToInput(125000)).toBe('1250');
    expect(centsToInput(125005)).toBe('1250.05');
    expect(formatUsd(125000)).toBe('$1,250');
    expect(formatUsd(99)).toBe('$0.99');
    expect(formatUsdRange(4000, 12000)).toBe('$40–$120');
    expect(formatUsdRange(5000, 5000)).toBe('$50');
  });
});

describe('draft from the AI identification', () => {
  it('fills every field, keeps the sticky location and leaves the decision to the user', () => {
    const d = draftFromExtraction(sampleExtraction(), location);
    expect(d).toMatchObject({
      title: 'Sterling silver serving spoon',
      category: 'Collectibles',
      makerMarks: 'Lion passant, anchor, date letter partly worn',
      aiValueLow: '40',
      aiValueHigh: '120',
      aiSearchTerms: 'Birmingham sterling serving spoon floral sold\nArt Nouveau silver spoon lion anchor',
      aiConfidence: 'medium',
      locationRoom: 'Dining Room',
      locationSpot: 'China Cabinet',
      disposition: 'Undecided',
      confirmedValue: '',
      provenance: '',
    });
    expect(d.spans).toEqual([
      expect.objectContaining({ field: 'maker_marks', rawGuess: 'date letter "c"?', resolved: false }),
    ]);
  });

  it('maps model field names (with or without an index) onto form fields', () => {
    expect(spanTarget('maker_marks')).toBe('makerMarks');
    expect(spanTarget('search_terms[1]')).toBe('aiSearchTerms');
    expect(spanTarget('value_high_usd')).toBe('aiValueHigh');
    expect(spanTarget('weight')).toBeNull();
  });

  it('highlights a field until its doubt is resolved', () => {
    let d = draftFromExtraction(sampleExtraction(), null);
    expect(openSpansFor(d, 'makerMarks')).toHaveLength(1);
    expect(openSpansFor(d, 'title')).toHaveLength(0);
    d = draftReducer(d, { type: 'setSpanResolved', key: d.spans[0]!.key, resolved: true });
    expect(openSpansFor(d, 'makerMarks')).toHaveLength(0);
    expect(openSpanCount(d)).toBe(0);
  });
});

describe('toItemInput', () => {
  it('builds valid input in cents, one search term per line, needs_review while doubts are open', () => {
    const r = toItemInput(draftFromExtraction(sampleExtraction(), location), photos);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(ItemInputSchema.safeParse(r.input).success).toBe(true);
    expect(r.input).toMatchObject({
      aiValueLowCents: 4000,
      aiValueHighCents: 12000,
      aiSearchTerms: ['Birmingham sterling serving spoon floral sold', 'Art Nouveau silver spoon lion anchor'],
      makerMarks: 'Lion passant, anchor, date letter partly worn',
      locationRoom: 'Dining Room',
      status: 'needs_review',
      photos,
    });
    expect(r.input.uncertainSpans[0]).toMatchObject({ field: 'maker_marks', resolved: false });
  });

  it('is verified once every doubt is resolved', () => {
    let d = draftFromExtraction(sampleExtraction(), null);
    d = draftReducer(d, { type: 'setSpanResolved', key: d.spans[0]!.key, resolved: true });
    const r = toItemInput(d, []);
    expect(r.ok && r.input.status).toBe('verified');
  });

  it('turns blank text into null and keeps multiline provenance', () => {
    let d = emptyDraft(null);
    d = draftReducer(d, { type: 'set', field: 'title', value: '  Quilt  ' });
    d = draftReducer(d, { type: 'setCategory', value: 'Other' });
    d = draftReducer(d, { type: 'set', field: 'provenance', value: 'Made by Great-Aunt Lil.\nShown at the 1952 county fair.' });
    const r = toItemInput(d, []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input).toMatchObject({
      title: 'Quilt',
      description: null,
      locationRoom: null,
      aiValueLowCents: null,
      aiSearchTerms: [],
      aiConfidence: null,
      provenance: 'Made by Great-Aunt Lil.\nShown at the 1952 county fair.',
      status: 'verified',
    });
  });

  const fails = (d: ItemDraft) => {
    const r = toItemInput(d, []);
    if (r.ok) throw new Error('expected failure');
    return r.errors;
  };
  const base = () => draftFromExtraction(sampleExtraction(), location);

  it('reports each problem on its own field', () => {
    expect(fails({ ...base(), aiValueLow: 'about 40' }).aiValueLow).toMatch(/dollar amount/);
    expect(fails({ ...base(), aiValueLow: '500' }).aiValueHigh).toMatch(/below low/);
    expect(fails({ ...base(), aiValueHigh: '' }).aiValueHigh).toMatch(/both/);
    expect(fails({ ...base(), title: ' ' }).title).toBeDefined();
    expect(fails({ ...base(), category: null }).category).toBe('Choose a category');
    expect(fails({ ...base(), disposition: 'Assigned', assignedTo: ' ' }).assignedTo).toMatch(/need a name/);
    expect(fails({ ...base(), valuationDate: '12/15/2026' }).valuationDate).toMatch(/YYYY-MM-DD/);
    expect(fails({ ...base(), locationRoom: '' }).locationRoom).toMatch(/spot needs a room/);
  });

  it('drops a leftover name when the disposition is no longer Assigned', () => {
    const d = { ...base(), disposition: 'Sell' as const, assignedTo: 'Anna' };
    const r = toItemInput(d, []);
    expect(r.ok && r.input.assignedTo).toBeNull();
  });
});

describe('editing a saved item', () => {
  it('round-trips through the database unchanged', async () => {
    const db = await openTestDb();
    const item = await createItem(db, sampleItem({ confirmedValueCents: 2550, valuationDate: '2026-12-01', disposition: 'Assigned', assignedTo: 'Anna' }));
    const r = toItemInput(draftFromItem(item), item.photos.map(({ id: _id, ...p }) => p));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const { id: _i, uuid: _u, entryCode: _e, createdAt: _c, updatedAt: _t, photos: _p, uncertainSpans, ...fields } = item;
    const { photos: _ip, uncertainSpans: spans, ...inputFields } = r.input;
    expect(inputFields).toEqual(fields);
    expect(spans).toEqual(uncertainSpans.map(({ id: _id, ...s }) => s));
  });
});

describe('todayIso', () => {
  it('uses local calendar date', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('setLocation', () => {
  it('fills room and spot', () => {
    const d = draftReducer(emptyDraft(null), { type: 'setLocation', location: { room: 'Attic', spot: null } });
    expect([d.locationRoom, d.locationSpot]).toEqual(['Attic', '']);
  });
});
