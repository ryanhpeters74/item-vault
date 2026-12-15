import { z } from 'zod';
import type { SqlExecutor } from './driver';
import { parseOrThrow } from './errors';

/**
 * Every identification attempt, successful or not, is recorded with the model's raw response,
 * so a failure can always be inspected rather than lost. Runs start unlinked and are linked
 * to the item by createItem, in the same transaction that saves it.
 */

export const ExtractionRunInputSchema = z
  .strictObject({
    providerKind: z.string().regex(/\S/),
    model: z.string().regex(/\S/),
    startedAt: z.iso.datetime(),
    durationMs: z.number().int().nonnegative().nullable(),
    outcome: z.enum(['success', 'error']),
    errorKind: z.string().regex(/\S/).nullable(),
    rawResponse: z.string().nullable(),
    validationIssues: z.array(z.unknown()).nullable(),
  })
  .refine((r) => (r.outcome === 'success') === (r.errorKind === null), {
    message: 'errorKind must be null exactly when outcome is success',
    path: ['errorKind'],
  });

export type ExtractionRunInput = z.infer<typeof ExtractionRunInputSchema>;

export interface ExtractionRun extends ExtractionRunInput {
  id: number;
  itemId: number | null;
}

interface RunRow {
  id: number;
  item_id: number | null;
  provider_kind: string;
  model: string;
  started_at: string;
  duration_ms: number | null;
  outcome: 'success' | 'error';
  error_kind: string | null;
  raw_response: string | null;
  validation_issues_json: string | null;
}

export async function recordExtractionRun(ex: SqlExecutor, input: ExtractionRunInput): Promise<number> {
  const run = parseOrThrow('extraction run', ExtractionRunInputSchema, input);
  const r = await ex.run(
    `INSERT INTO extraction_runs
       (item_id, provider_kind, model, started_at, duration_ms, outcome, error_kind,
        raw_response, validation_issues_json)
     VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      run.providerKind,
      run.model,
      run.startedAt,
      run.durationMs,
      run.outcome,
      run.errorKind,
      run.rawResponse,
      run.validationIssues === null ? null : JSON.stringify(run.validationIssues),
    ],
  );
  return r.lastInsertRowId;
}

export async function listRunsForItem(ex: SqlExecutor, itemId: number): Promise<ExtractionRun[]> {
  const rows = await ex.all<RunRow>(
    'SELECT * FROM extraction_runs WHERE item_id = ? ORDER BY started_at DESC, id DESC',
    [itemId],
  );
  return rows.map((row) => ({
    id: row.id,
    itemId: row.item_id,
    providerKind: row.provider_kind,
    model: row.model,
    startedAt: row.started_at,
    durationMs: row.duration_ms,
    outcome: row.outcome,
    errorKind: row.error_kind,
    rawResponse: row.raw_response,
    validationIssues:
      row.validation_issues_json === null ? null : (JSON.parse(row.validation_issues_json) as unknown[]),
  }));
}
