import {
  ANTHROPIC_VERSION,
  buildAnthropicExtract,
  buildAnthropicValidate,
  createAnthropicProvider,
  interpretAnthropicResponse,
  supportsEffort,
  usesServerFallback,
} from '@/vision/providers/anthropic';
import { photoLabel, SYSTEM_PROMPT, userPrompt } from '@/vision/prompt';
import { PROVIDER_EXTRACTION_SCHEMA } from '@/vision/providerSchema';
import { createVisionProvider, DEFAULT_VISION_CONFIG } from '@/vision/registry';
import { response, sampleExtraction, samplePhotos, stubFetch } from '../support/fixtures';

const KEY = 'sk-test-SECRET-123';
const req = { photos: samplePhotos(2) };
const json = JSON.stringify(sampleExtraction());
const cfg = { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' };

describe('prompt', () => {
  it('asks for conservative ranges, sold-comp queries and explicit uncertainty', () => {
    expect(SYSTEM_PROMPT).toMatch(/never an appraisal/i);
    expect(SYSTEM_PROMPT).toMatch(/sold/i);
    expect(SYSTEM_PROMPT).toMatch(/unreadable/i);
    expect(SYSTEM_PROMPT).toMatch(/authenticity/i);
    expect(SYSTEM_PROMPT).toContain('Glassware/China');
  });

  it('labels each photo with its slot', () => {
    expect(photoLabel(0, 'overall')).toBe('Photo 1 (overall view):');
    expect(photoLabel(1, 'mark_or_serial')).toMatch(/^Photo 2 \(close-up of a maker's mark/);
    expect(userPrompt(1)).toMatch(/^The photo shows one item/);
    expect(userPrompt(3)).toMatch(/^The 3 photos show one item/);
  });
});

describe('anthropic adapter', () => {
  it('sends every photo of the item in one structured-output request, labelled by slot', () => {
    const call = buildAnthropicExtract(cfg, req, KEY);
    expect(call.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call.headers['x-api-key']).toBe(KEY);
    expect(call.headers['anthropic-version']).toBe(ANTHROPIC_VERSION);
    const body = JSON.parse(call.body!);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.system).toBe(SYSTEM_PROMPT);
    expect(body.output_config.format).toEqual({ type: 'json_schema', schema: PROVIDER_EXTRACTION_SCHEMA });
    expect(body.output_config.effort).toBe('high');
    expect(body).not.toHaveProperty('thinking');
    expect(body).not.toHaveProperty('temperature');
    const content = body.messages[0].content;
    expect(body.messages).toHaveLength(1);
    expect(content.map((c: { type: string }) => c.type)).toEqual(['text', 'image', 'text', 'image', 'text']);
    expect(content[0].text).toBe('Photo 1 (overall view):');
    expect(content[2].text).toMatch(/^Photo 2 \(close-up/);
    expect(content[1].source).toEqual({ type: 'base64', media_type: 'image/jpeg', data: 'QUJD' });
  });

  it('opts into server-side refusal fallback for supported first-party models only', () => {
    expect(usesServerFallback('https://api.anthropic.com', 'claude-opus-5-5')).toBe(true);
    expect(usesServerFallback('https://api.anthropic.com', 'claude-haiku-4-5')).toBe(false);
    const call = buildAnthropicExtract(cfg, req, KEY);
    expect(call.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
    expect(JSON.parse(call.body!).fallbacks).toBe('default');
    const plain = buildAnthropicExtract({ ...cfg, model: 'claude-haiku-4-5' }, req, KEY);
    expect(plain.headers).not.toHaveProperty('anthropic-beta');
    expect(JSON.parse(plain.body!)).not.toHaveProperty('fallbacks');
  });

  it('sends effort only to models that accept it', () => {
    expect(supportsEffort('claude-opus-5-5')).toBe(true);
    expect(supportsEffort('claude-haiku-4-5')).toBe(false);
  });

  it('reads the text block and ignores thinking blocks', () => {
    const r = interpretAnthropicResponse(
      response(
        200,
        {
          content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: json }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 5000, output_tokens: 400 },
        },
        { 'request-id': 'req_1' },
      ),
    );
    expect(r).toEqual({ ok: true, text: json, requestId: 'req_1', usage: { inputTokens: 5000, outputTokens: 400 } });
  });

  it('maps refusal, max_tokens and HTTP errors', () => {
    const refused = interpretAnthropicResponse(
      response(200, { content: [], stop_reason: 'refusal', stop_details: { category: 'cyber', explanation: 'Not this.' } }),
    );
    expect(!refused.ok && refused.error).toEqual({ kind: 'refusal', message: 'Not this.' });
    const cut = interpretAnthropicResponse(response(200, { content: [{ type: 'text', text: '{"ti' }], stop_reason: 'max_tokens' }));
    expect(!cut.ok && cut.error.kind).toBe('truncated');
    const r401 = interpretAnthropicResponse(response(401, { type: 'error', error: { message: 'invalid x-api-key' } }));
    expect(!r401.ok && r401.error).toEqual({ kind: 'http', status: 401, message: 'invalid x-api-key', retryable: false });
    const r529 = interpretAnthropicResponse(response(529, { type: 'error', error: { message: 'Overloaded' } }));
    expect(!r529.ok && r529.error.kind === 'http' && r529.error.retryable).toBe(true);
  });

  it('validates the key with a models lookup', () => {
    expect(buildAnthropicValidate(cfg, KEY)).toMatchObject({ method: 'GET', url: 'https://api.anthropic.com/v1/models/claude-opus-5-5' });
  });
});

describe('provider (adapter + shared HTTP plumbing)', () => {
  const ok = { content: [{ type: 'text', text: json }], stop_reason: 'end_turn' };

  it('returns validated data, the raw text and timing metadata', async () => {
    const f = stubFetch(200, ok, { 'request-id': 'req_9' });
    let t = 1_000_000;
    const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch, now: () => (t += 250) });
    const r = await p.extract(req);
    expect(r.ok && r.data).toEqual(sampleExtraction());
    expect(r.raw).toBe(json);
    expect(r.meta).toMatchObject({ providerKind: 'anthropic', model: 'claude-opus-5-5', requestId: 'req_9', durationMs: 250 });
    expect(f.calls).toHaveLength(1);
  });

  it('the registry builds the default Opus 5.5 provider on the first-party API', async () => {
    const f = stubFetch(200, ok);
    const p = createVisionProvider(DEFAULT_VISION_CONFIG, { getApiKey: async () => KEY, fetch: f.fetch });
    expect(p.model).toBe('claude-opus-5-5');
    await p.extract(req);
    expect(f.calls[0]!.url).toBe('https://api.anthropic.com/v1/messages');
  });

  it('fails as not_configured without calling the network when no key is saved', async () => {
    const f = stubFetch(200, ok);
    const p = createAnthropicProvider(cfg, { getSecret: async () => null, fetch: f.fetch });
    const r = await p.extract(req);
    expect(!r.ok && r.error.kind).toBe('not_configured');
    expect(f.calls).toHaveLength(0);
  });

  it('refuses an empty request and oversized payloads before sending', async () => {
    const f = stubFetch(200, ok);
    const p = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch });
    expect((await p.extract({ photos: [] })).ok).toBe(false);
    const big = await p.extract({ photos: samplePhotos(1, 'A'.repeat(10_000_001)) });
    expect(!big.ok && big.error).toEqual({ kind: 'payload_too_large', bytes: 10_000_001, limitBytes: 10_000_000 });
    expect(f.calls).toHaveLength(0);
  });

  it('keeps the raw text when the JSON fails validation (e.g. a single value instead of a range)', async () => {
    const { value_high_usd: _h, ...single } = sampleExtraction();
    const badText = JSON.stringify({ ...single, appraised_value_usd: 80 });
    const f = stubFetch(200, { content: [{ type: 'text', text: badText }], stop_reason: 'end_turn' });
    const r = await createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch }).extract(req);
    expect(!r.ok && r.error.kind).toBe('schema_mismatch');
    expect(r.raw).toBe(badText);
  });

  it('never leaks the key into results', async () => {
    const f = stubFetch(401, { type: 'error', error: { message: 'invalid x-api-key' } });
    const r = await createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: f.fetch }).extract(req);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it('maps network failures, cancellation and timeouts', async () => {
    const failing = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    const net = await createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: failing }).extract(req);
    expect(!net.ok && net.error).toEqual({ kind: 'network', message: 'Network request failed' });

    const hanging = ((_u: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
      })) as unknown as typeof fetch;
    const controller = new AbortController();
    const pending = createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: hanging }).extract(req, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 5);
    expect(await pending).toMatchObject({ ok: false, error: { kind: 'aborted' } });

    const timedOut = await createAnthropicProvider(cfg, { getSecret: async () => KEY, fetch: hanging }).extract(req, {
      timeoutMs: 10,
    });
    expect(!timedOut.ok && timedOut.error).toEqual({ kind: 'timeout', timeoutMs: 10 });
  });
});
