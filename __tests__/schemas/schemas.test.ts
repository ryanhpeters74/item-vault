import { BackupSchema, BACKUP_FORMAT, BACKUP_VERSION, type Backup } from '@/schemas/backup';
import { EntryCodeSchema, formatEntryCode } from '@/schemas/common';
import { ItemExtractionSchema, type ItemExtraction } from '@/schemas/extraction';
import { ItemInputSchema } from '@/schemas/item';
import { sampleItem } from '../support/testDb';

const issues = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  r.error?.issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`) ?? [];

describe('entry codes', () => {
  it('formats with at least three digits', () => {
    expect(formatEntryCode(1)).toBe('P-001');
    expect(formatEntryCode(42)).toBe('P-042');
    expect(formatEntryCode(1234)).toBe('P-1234');
    expect(() => formatEntryCode(0)).toThrow(RangeError);
    expect(() => formatEntryCode(1.5)).toThrow(RangeError);
  });

  it('validates the label format', () => {
    expect(EntryCodeSchema.safeParse('P-001').success).toBe(true);
    expect(EntryCodeSchema.safeParse('P-1').success).toBe(false);
    expect(EntryCodeSchema.safeParse('p-001').success).toBe(false);
  });
});

describe('ItemInputSchema', () => {
  it('accepts the sample item', () => {
    expect(issues(ItemInputSchema.safeParse(sampleItem()))).toEqual([]);
  });

  it('rejects unknown keys and missing keys instead of stripping or defaulting', () => {
    expect(ItemInputSchema.safeParse({ ...sampleItem(), extra: 1 }).success).toBe(false);
    const { provenance: _p, ...missing } = sampleItem();
    expect(ItemInputSchema.safeParse(missing).success).toBe(false);
  });

  it.each([
    ['unknown category', { category: 'Cars' }, 'category'],
    ['half a value range', { aiValueHighCents: null }, 'aiValueHighCents'],
    ['low above high', { aiValueLowCents: 9000 }, 'aiValueHighCents'],
    ['fractional cents', { confirmedValueCents: 10.5 }, 'confirmedValueCents'],
    ['negative value', { confirmedValueCents: -1 }, 'confirmedValueCents'],
    ['Assigned without a name', { disposition: 'Assigned', assignedTo: ' ' }, 'assignedTo'],
    ['a name without Assigned', { disposition: 'Donate', assignedTo: 'Anna' }, 'assignedTo'],
    ['bad valuation date', { valuationDate: '12/01/2026' }, 'valuationDate'],
    ['spot without a room', { locationRoom: null }, 'locationRoom'],
    ['absolute photo path', { photos: [{ ...sampleItem().photos[0]!, originalPath: '/data/x.jpg' }] }, 'photos.0.originalPath'],
    ['crop outside the image', { photos: [{ ...sampleItem().photos[0]!, crop: { x: 0.5, y: 0, width: 0.6, height: 1 } }] }, 'photos.0.crop'],
    ['photos out of slot order', { photos: [...sampleItem().photos].reverse() }, 'photos.1.slot'],
  ])('rejects %s', (_label, override, path) => {
    const r = ItemInputSchema.safeParse({ ...sampleItem(), ...override });
    expect(r.success).toBe(false);
    expect(issues(r).some((i) => i.startsWith(`${path}:`))).toBe(true);
  });

  it('accepts several photos in the same slot', () => {
    const [overall, mark] = sampleItem().photos;
    expect(ItemInputSchema.safeParse(sampleItem({ photos: [overall!, overall!, mark!, mark!] })).success).toBe(true);
  });
});

describe('ItemExtractionSchema', () => {
  const good: ItemExtraction = {
    title: 'Sterling silver serving spoon',
    category: 'Collectibles',
    description: 'Large serving spoon with floral handle.',
    materials: 'Sterling silver',
    era_or_style: 'Art Nouveau, c. 1900–1910',
    maker_marks: 'Lion passant, anchor, date letter partly worn',
    condition_notes: 'Light surface scratches',
    value_low_usd: 40,
    value_high_usd: 120,
    search_terms: ['Birmingham sterling serving spoon floral sold', 'Art Nouveau silver spoon lion anchor'],
    confidence: 'medium',
    uncertain_spans: [{ field: 'maker_marks', raw_guess: 'date letter "c"?', reason: 'mark worn, cannot confirm year' }],
  };

  it('accepts a well-formed response', () => {
    expect(issues(ItemExtractionSchema.safeParse(good))).toEqual([]);
  });

  it('requires a range, not a single value, and keeps low <= high', () => {
    const { value_high_usd: _h, ...noHigh } = good;
    expect(ItemExtractionSchema.safeParse(noHigh).success).toBe(false);
    expect(ItemExtractionSchema.safeParse({ ...good, value_low_usd: 500 }).success).toBe(false);
    expect(ItemExtractionSchema.safeParse({ ...good, value_low_usd: 50, value_high_usd: 50 }).success).toBe(true);
  });

  it('requires 2–3 search terms', () => {
    expect(ItemExtractionSchema.safeParse({ ...good, search_terms: ['one'] }).success).toBe(false);
    expect(ItemExtractionSchema.safeParse({ ...good, search_terms: ['a', 'b', 'c', 'd'] }).success).toBe(false);
  });

  it('does not coerce: string numbers, unknown keys and unknown categories fail', () => {
    expect(ItemExtractionSchema.safeParse({ ...good, value_low_usd: '40' }).success).toBe(false);
    expect(ItemExtractionSchema.safeParse({ ...good, appraisal: 80 }).success).toBe(false);
    expect(ItemExtractionSchema.safeParse({ ...good, category: 'Silverware' }).success).toBe(false);
  });
});

describe('BackupSchema', () => {
  const backup = (): Backup => ({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-14T10:00:00.000Z',
    lastEntryNumber: 3,
    lastLocation: { room: 'Den', spot: null },
    items: [
      {
        uuid: 'u1',
        entryCode: 'P-001',
        createdAt: '2026-12-14T09:00:00.000Z',
        updatedAt: '2026-12-14T09:00:00.000Z',
        item: sampleItem(),
      },
    ],
  });

  it('accepts a valid backup', () => {
    expect(issues(BackupSchema.safeParse(backup()))).toEqual([]);
  });

  it('rejects duplicate codes and codes above the counter', () => {
    const b = backup();
    b.items.push({ ...b.items[0]!, uuid: 'u2' });
    expect(issues(BackupSchema.safeParse(b))).toContain('items.1.entryCode: duplicate P-001');
    expect(BackupSchema.safeParse({ ...backup(), lastEntryNumber: 0 }).success).toBe(false);
  });
});
