import Database from 'better-sqlite3';
import { createSerializedDriver, type SqlDriver, type SqlParams } from '@/db/driver';
import { migrate } from '@/db/migrate';
import type { ItemInput } from '@/schemas/item';

/**
 * better-sqlite3 behind the same SqlDriver/createSerializedDriver the app uses, so tests cover
 * the real migration SQL, CHECK constraints, triggers, FTS5 and transaction logic.
 * Test-only: devDependency.
 */
export function openRawTestDriver(): { driver: SqlDriver; raw: Database.Database } {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const bind = (p?: SqlParams) => (p ? [...p] : []);
  const driver = createSerializedDriver({
    exec: async (sql) => {
      raw.exec(sql);
    },
    run: async (sql, params) => {
      const r = raw.prepare(sql).run(...bind(params));
      return { changes: r.changes, lastInsertRowId: Number(r.lastInsertRowid) };
    },
    all: async <T>(sql: string, params?: SqlParams) => raw.prepare(sql).all(...bind(params)) as T[],
    get: async <T>(sql: string, params?: SqlParams) =>
      (raw.prepare(sql).get(...bind(params)) as T | undefined) ?? null,
    close: async () => {
      raw.close();
    },
  });
  return { driver, raw };
}

export async function openTestDb(): Promise<SqlDriver> {
  const { driver } = openRawTestDriver();
  await migrate(driver);
  return driver;
}

export function sampleItem(overrides: Partial<ItemInput> = {}): ItemInput {
  return {
    title: 'Haviland Limoges dinner plate',
    category: 'Glassware/China',
    description: 'White porcelain dinner plate with gold rim and pink rose transfer.',
    materials: 'Porcelain, gilt',
    eraOrStyle: 'Late Victorian, c. 1890',
    makerMarks: 'H & Co. Limoges France (green underglaze)',
    conditionNotes: 'Light wear to gilt rim',
    locationRoom: 'Dining Room',
    locationSpot: 'China Cabinet',
    provenance: 'Wedding gift to Grandma Ruth in 1946.\nService for 12.',
    aiValueLowCents: 1500,
    aiValueHighCents: 4000,
    aiSearchTerms: ['Haviland Limoges dinner plate gold rim roses', 'H&Co Limoges plate sold'],
    aiConfidence: 'medium',
    confirmedValueCents: null,
    valuationDate: null,
    disposition: 'Undecided',
    assignedTo: null,
    status: 'needs_review',
    photos: [
      {
        slot: 'overall',
        originalPath: 'photos/a/overall-0.orig.jpg',
        processedPath: 'photos/a/overall-0.jpg',
        width: 1200,
        height: 1200,
        rotation: 0,
        crop: null,
      },
      {
        slot: 'mark_or_serial',
        originalPath: 'photos/a/mark-0.orig.jpg',
        processedPath: 'photos/a/mark-0.jpg',
        width: 800,
        height: 600,
        rotation: 90,
        crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.5 },
      },
    ],
    uncertainSpans: [{ field: 'era_or_style', rawGuess: 'c. 1890', reason: 'mark partly worn', resolved: false }],
    ...overrides,
  };
}
