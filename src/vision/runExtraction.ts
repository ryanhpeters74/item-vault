import type { SqlExecutor } from '@/db/driver';
import { recordExtractionRun } from '@/db/extractionRunsRepo';
import type { ExtractionResult, ExtractOptions, PhotoImage, VisionProvider } from './VisionProvider';

export interface RecordedExtraction {
  result: ExtractionResult;
  /** Row in extraction_runs; linked to the item when it is saved. */
  runId: number;
}

/**
 * Prepares the photos, calls the provider once, and records the attempt with its raw response,
 * whatever the outcome. If the record cannot be written the call throws: a run is never lost
 * silently. Retrying is the user's decision, never automatic.
 */
export async function extractAndRecord(
  db: SqlExecutor,
  provider: VisionProvider,
  getPhotos: () => Promise<PhotoImage[]>,
  opts: ExtractOptions & { now?: () => number } = {},
): Promise<RecordedExtraction> {
  const now = opts.now ?? Date.now;
  const startMs = now();
  let result: ExtractionResult;
  try {
    const photos = await getPhotos();
    result = await provider.extract({ photos }, opts);
  } catch (e) {
    result = {
      ok: false,
      error: { kind: 'image_prep', message: e instanceof Error ? e.message : String(e) },
      raw: null,
      meta: {
        providerKind: provider.kind,
        model: provider.model,
        startedAt: new Date(startMs).toISOString(),
        durationMs: Math.max(0, Math.round(now() - startMs)),
      },
    };
  }

  const runId = await recordExtractionRun(db, {
    providerKind: result.meta.providerKind,
    model: result.meta.model,
    startedAt: result.meta.startedAt,
    durationMs: result.meta.durationMs,
    outcome: result.ok ? 'success' : 'error',
    errorKind: result.ok ? null : result.error.kind,
    rawResponse: result.raw,
    validationIssues: !result.ok && result.error.kind === 'schema_mismatch' ? result.error.issues : null,
  });
  return { result, runId };
}
