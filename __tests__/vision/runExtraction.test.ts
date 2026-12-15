import type { SqlDriver } from '@/db/driver';
import { listRunsForItem } from '@/db/extractionRunsRepo';
import { createItem } from '@/db/itemsRepo';
import { createAnthropicProvider } from '@/vision/providers/anthropic';
import { extractAndRecord } from '@/vision/runExtraction';
import { sampleExtraction, samplePhotos, stubFetch } from '../support/fixtures';
import { openTestDb, sampleItem } from '../support/testDb';

const cfg = { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' };
const KEY = 'sk-test-SECRET-456';

let db: SqlDriver;
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(async () => {
  await db.close();
});

const allRuns = () =>
  db.all<{ id: number; outcome: string; error_kind: string | null; raw_response: string | null; validation_issues_json: string | null; item_id: number | null }>(
    'SELECT * FROM extraction_runs ORDER BY id',
  );

const provider = (status: number, body: unknown) =>
  createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: stubFetch(status, body).fetch });

it('records a successful run with its raw response', async () => {
  const text = JSON.stringify(sampleExtraction());
  const { result, runId } = await extractAndRecord(
    db,
    provider(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn' }),
    async () => samplePhotos(2),
  );
  expect(result.ok).toBe(true);
  expect((await allRuns())[0]).toMatchObject({ id: runId, outcome: 'success', error_kind: null, raw_response: text, item_id: null });
});

it('records a schema mismatch with its issues and raw text', async () => {
  const text = JSON.stringify({ ...sampleExtraction(), title: '' });
  const { result } = await extractAndRecord(
    db,
    provider(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn' }),
    async () => samplePhotos(1),
  );
  expect(!result.ok && result.error.kind).toBe('schema_mismatch');
  const [run] = await allRuns();
  expect(run).toMatchObject({ outcome: 'error', error_kind: 'schema_mismatch', raw_response: text });
  expect(JSON.parse(run!.validation_issues_json!)[0].path).toEqual(['title']);
});

it('records a photo preparation failure without calling the network', async () => {
  const f = stubFetch(200, {});
  const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch });
  const { result } = await extractAndRecord(db, p, async () => {
    throw new Error('Could not read photo 2');
  });
  expect(!result.ok && result.error).toEqual({ kind: 'image_prep', message: 'Could not read photo 2' });
  expect(f.calls).toHaveLength(0);
  expect((await allRuns())[0]).toMatchObject({ outcome: 'error', error_kind: 'image_prep', raw_response: null });
});

it('never stores the API key', async () => {
  await extractAndRecord(db, provider(401, { error: { message: 'invalid x-api-key' } }), async () => samplePhotos(1));
  expect(JSON.stringify(await allRuns())).not.toContain(KEY);
});

it('createItem links every run of the capture, failed ones included', async () => {
  const p = provider(500, { error: { message: 'boom' } });
  const a = await extractAndRecord(db, p, async () => samplePhotos(1));
  const b = await extractAndRecord(db, p, async () => samplePhotos(1));
  const item = await createItem(db, sampleItem(), { extractionRunIds: [a.runId, b.runId] });
  expect((await listRunsForItem(db, item.id)).map((r) => r.id).sort()).toEqual([a.runId, b.runId].sort());
});

it('createItem saves nothing, and issues no code, if a run is unknown or already linked', async () => {
  const p = provider(500, {});
  const a = await extractAndRecord(db, p, async () => samplePhotos(1));
  await createItem(db, sampleItem(), { extractionRunIds: [a.runId] });
  await expect(createItem(db, sampleItem(), { extractionRunIds: [a.runId] })).rejects.toThrow(/extraction run/);
  await expect(createItem(db, sampleItem(), { extractionRunIds: [9999] })).rejects.toThrow(/extraction run/);
  expect(await db.get('SELECT COUNT(*) AS n FROM items')).toEqual({ n: 1 });
  expect((await createItem(db, sampleItem())).entryCode).toBe('P-002');
});
