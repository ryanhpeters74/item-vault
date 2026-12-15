import { ItemExtractionSchema, type ItemExtraction } from '@/schemas/extraction';
import type { VisionError } from './VisionProvider';

export type ParseOutcome = { ok: true; data: ItemExtraction } | { ok: false; error: VisionError };

/**
 * A response wrapped in a single markdown code fence is unwrapped (some OpenAI-compatible
 * servers add one even in JSON mode). The JSON inside is not altered in any way.
 */
function unwrapFence(text: string): string {
  const m = /^\s*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text);
  return m ? m[1]! : text;
}

/**
 * Model text → JSON → strict Zod validation. Never throws. Unknown keys, missing keys and
 * wrong types are all failures: nothing is stripped, coerced or defaulted.
 */
export function parseExtractionText(text: string): ParseOutcome {
  const body = unwrapFence(text);
  if (!/\S/.test(body)) {
    return { ok: false, error: { kind: 'invalid_json', message: 'The response was empty.' } };
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (e) {
    return {
      ok: false,
      error: { kind: 'invalid_json', message: e instanceof Error ? e.message : String(e) },
    };
  }
  const parsed = ItemExtractionSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: { kind: 'schema_mismatch', issues: parsed.error.issues } };
  return { ok: true, data: parsed.data };
}
