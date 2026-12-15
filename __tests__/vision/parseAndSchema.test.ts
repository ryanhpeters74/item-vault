import { z } from 'zod';
import { ItemExtractionSchema } from '@/schemas/extraction';
import { describeVisionError } from '@/vision/errors';
import { parseExtractionText } from '@/vision/parseResponse';
import { PROVIDER_EXTRACTION_SCHEMA, toProviderSchema } from '@/vision/providerSchema';
import type { VisionError } from '@/vision/VisionProvider';
import { sampleExtraction } from '../support/fixtures';

function walk(node: unknown, visit: (obj: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) node.forEach((n) => walk(n, visit));
  else if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>);
    Object.values(node).forEach((n) => walk(n, visit));
  }
}

describe('provider schema', () => {
  const banned = ['$schema', 'pattern', 'minimum', 'maximum', 'minLength', 'maxLength', 'exclusiveMinimum', 'maxItems'];

  it('removes keywords structured outputs reject', () => {
    walk(PROVIDER_EXTRACTION_SCHEMA, (obj) => {
      for (const k of banned) expect(obj).not.toHaveProperty(k);
      if ('minItems' in obj) expect(obj.minItems).toBeLessThanOrEqual(1);
    });
  });

  it('keeps every object closed and every property required', () => {
    let objects = 0;
    walk(PROVIDER_EXTRACTION_SCHEMA, (obj) => {
      if (obj.type === 'object') {
        objects++;
        expect(obj.additionalProperties).toBe(false);
        expect([...(obj.required as string[])].sort()).toEqual(Object.keys(obj.properties as object).sort());
      }
    });
    expect(objects).toBe(2); // item, uncertain span
  });

  it('offers exactly the app categories and a value range, not a single value', () => {
    const props = PROVIDER_EXTRACTION_SCHEMA.properties as Record<string, { enum?: string[] }>;
    expect(props.category!.enum).toContain('Glassware/China');
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['value_low_usd', 'value_high_usd', 'search_terms', 'maker_marks']));
  });

  it('stays within the Claude API union-type limit', () => {
    let unions = 0;
    walk(PROVIDER_EXTRACTION_SCHEMA, (obj) => {
      if (Array.isArray(obj.anyOf) || Array.isArray(obj.type)) unions++;
    });
    expect(unions).toBeLessThanOrEqual(16);
  });

  it('does not mutate its input', () => {
    const source = z.toJSONSchema(ItemExtractionSchema);
    const before = JSON.stringify(source);
    toProviderSchema(source);
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe('parseExtractionText', () => {
  it('accepts valid JSON exactly as returned', () => {
    const x = sampleExtraction();
    expect(parseExtractionText(JSON.stringify(x))).toEqual({ ok: true, data: x });
  });

  it('unwraps a single json code fence', () => {
    const x = sampleExtraction();
    expect(parseExtractionText('```json\n' + JSON.stringify(x, null, 2) + '\n```\n')).toEqual({ ok: true, data: x });
  });

  it('reports invalid or empty JSON', () => {
    const bad = parseExtractionText('{"title": "Vase",');
    expect(!bad.ok && bad.error.kind).toBe('invalid_json');
    const empty = parseExtractionText('  ');
    expect(!empty.ok && empty.error.kind).toBe('invalid_json');
  });

  it('reports a low value above the high one as a schema mismatch', () => {
    const r = parseExtractionText(JSON.stringify({ ...sampleExtraction(), value_low_usd: 500 }));
    expect(!r.ok && r.error.kind).toBe('schema_mismatch');
  });
});

describe('describeVisionError', () => {
  const all: VisionError[] = [
    { kind: 'not_configured', message: 'No key' },
    { kind: 'image_prep', message: 'x' },
    { kind: 'payload_too_large', bytes: 12_000_000, limitBytes: 10_000_000 },
    { kind: 'network', message: 'offline' },
    { kind: 'timeout', timeoutMs: 180_000 },
    { kind: 'aborted' },
    { kind: 'http', status: 401, message: 'bad key', retryable: false },
    { kind: 'refusal', message: 'no' },
    { kind: 'truncated', message: 'cut' },
    { kind: 'invalid_json', message: 'bad' },
    { kind: 'schema_mismatch', issues: [{ code: 'custom', path: ['value_high_usd'], message: 'too low', input: 1 }] },
  ];

  it.each(all)('describes $kind without mentioning recipes or pages', (e) => {
    const d = describeVisionError(e);
    expect(d.title.length).toBeGreaterThan(0);
    expect(`${d.title} ${d.detail}`).not.toMatch(/recipe|page/i);
  });

  it('marks key problems as not retryable and transient ones as retryable', () => {
    expect(describeVisionError({ kind: 'http', status: 401, message: '', retryable: false }).title).toMatch(/API key/);
    expect(describeVisionError({ kind: 'not_configured', message: '' }).retryable).toBe(false);
    expect(describeVisionError({ kind: 'timeout', timeoutMs: 1000 }).retryable).toBe(true);
  });
});
