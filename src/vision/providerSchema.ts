import { z } from 'zod';
import { ItemExtractionSchema } from '@/schemas/extraction';

/**
 * Structured-output modes accept only a subset of JSON Schema: the Claude API rejects
 * numeric and string-length constraints, and support for `pattern` varies by provider.
 * This removes those keywords from the schema we SEND. It never relaxes validation:
 * every response is still checked against the full Zod schema, constraints included.
 */

const UNSUPPORTED_KEYWORDS = new Set([
  '$schema',
  'pattern',
  'format',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'maxItems',
  'uniqueItems',
]);

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function toProviderSchema(schema: unknown): Json {
  if (Array.isArray(schema)) return schema.map(toProviderSchema);
  if (schema === null || typeof schema !== 'object') return schema as Json;
  const out: { [key: string]: Json } = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (UNSUPPORTED_KEYWORDS.has(key)) continue;
    // minItems: only 0 and 1 are accepted, and search_terms (2–3) is enforced by Zod.
    if (key === 'minItems' && typeof value === 'number' && value > 1) continue;
    out[key] = toProviderSchema(value);
  }
  return out;
}

/** The extraction schema in the form sent to providers. Built once. */
export const PROVIDER_EXTRACTION_SCHEMA = toProviderSchema(z.toJSONSchema(ItemExtractionSchema)) as {
  [key: string]: Json;
};
