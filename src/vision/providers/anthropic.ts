import { photoLabel, SYSTEM_PROMPT, userPrompt } from '../prompt';
import { PROVIDER_EXTRACTION_SCHEMA } from '../providerSchema';
import type { ExtractionRequest, VisionProvider } from '../VisionProvider';
import {
  createHttpProvider,
  httpError,
  parseJsonBody,
  type AdapterSpec,
  type HttpCall,
  type HttpResponseLike,
  type Interpreted,
  type ProviderDeps,
} from '../httpProvider';

/**
 * Claude Messages API over plain fetch. Kept from RecipeVault, where this adapter is proven
 * on device; it is a pure request builder + response interpreter, unit-tested with a fake fetch.
 * - All photos of one item go in ONE request, each labelled with its slot.
 * - Structured outputs: output_config.format = json_schema (GA, no beta header).
 * - Thinking: left at the model default (adaptive on current models).
 * - Refusals arrive as HTTP 200 with stop_reason "refusal"; truncation as "max_tokens".
 */

export const ANTHROPIC_VERSION = '2026-10-21';
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
export const DEFAULT_MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 16_000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** Models that accept output_config.effort. Others get the model's default. */
export function supportsEffort(model: string): boolean {
  return /^claude-(fable|mythos|opus-5|sonnet-5|haiku-5|opus-4-[5-9]|sonnet-4-6)/.test(model);
}

/** Server-side refusal fallback: first-party API only, these models only. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
export function usesServerFallback(baseUrl: string, model: string): boolean {
  return baseUrl === ANTHROPIC_BASE_URL && FALLBACK_MODELS.has(model);
}

export interface AnthropicConfig {
  baseUrl: string;
  model: string;
}

export function buildAnthropicExtract(cfg: AnthropicConfig, req: ExtractionRequest, apiKey: string | null): HttpCall {
  const content: unknown[] = [];
  for (const p of req.photos) {
    content.push({ type: 'text', text: photoLabel(p.index, p.slot) });
    content.push({ type: 'image', source: { type: 'base64', media_type: p.mimeType, data: p.base64 } });
  }
  content.push({ type: 'text', text: userPrompt(req.photos.length) });

  const fallback = usesServerFallback(cfg.baseUrl, cfg.model);
  const body: Record<string, unknown> = {
    model: cfg.model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content }],
    output_config: {
      format: { type: 'json_schema', schema: PROVIDER_EXTRACTION_SCHEMA },
      ...(supportsEffort(cfg.model) ? { effort: 'high' } : {}),
    },
    ...(fallback ? { fallbacks: 'default' } : {}),
  };
  return {
    url: `${cfg.baseUrl}/v1/messages`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey ?? '',
      'anthropic-version': ANTHROPIC_VERSION,
      ...(fallback ? { 'anthropic-beta': FALLBACK_BETA } : {}),
    },
    body: JSON.stringify(body),
  };
}

interface MessageBody {
  content?: { type: string; text?: string }[];
  stop_reason?: string | null;
  stop_details?: { category?: string | null; explanation?: string | null } | null;
  usage?: { input_tokens?: number; output_tokens?: number };
}

export function interpretAnthropicResponse(res: HttpResponseLike): Interpreted {
  const requestId = res.header('request-id') ?? undefined;
  if (res.status < 200 || res.status >= 300) return { ok: false, error: httpError(res), requestId };
  const parsed = parseJsonBody<MessageBody>(res);
  if (!parsed.ok) return { ...parsed, requestId };
  const m = parsed.body;

  if (m.stop_reason === 'refusal') {
    const d = m.stop_details;
    const message = d?.explanation ?? (d?.category ? `Declined (${d.category}).` : 'The model declined this request.');
    return { ok: false, error: { kind: 'refusal', message }, requestId };
  }
  if (m.stop_reason === 'max_tokens') {
    return {
      ok: false,
      error: { kind: 'truncated', message: `The model reached its ${MAX_TOKENS}-token output limit.` },
      requestId,
    };
  }
  const texts = (m.content ?? []).filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text!);
  if (texts.length === 0) {
    return { ok: false, error: { kind: 'invalid_json', message: 'The response contained no text.' }, requestId };
  }
  return {
    ok: true,
    text: texts.join(''),
    requestId,
    usage: { inputTokens: m.usage?.input_tokens, outputTokens: m.usage?.output_tokens },
  };
}

export function buildAnthropicValidate(cfg: AnthropicConfig, apiKey: string | null): HttpCall {
  return {
    url: `${cfg.baseUrl}/v1/models/${encodeURIComponent(cfg.model)}`,
    method: 'GET',
    headers: { 'x-api-key': apiKey ?? '', 'anthropic-version': ANTHROPIC_VERSION },
  };
}

export function createAnthropicProvider(cfg: AnthropicConfig, deps: ProviderDeps): VisionProvider {
  const spec: AdapterSpec = {
    kind: 'anthropic',
    model: cfg.model,
    secretRequired: true,
    maxImageBytes: 10_000_000,
    maxTotalImageBytes: 100_000_000,
    buildExtract: (req, key) => buildAnthropicExtract(cfg, req, key),
    interpretExtract: interpretAnthropicResponse,
    buildValidate: (key) => buildAnthropicValidate(cfg, key),
  };
  return createHttpProvider(spec, deps);
}
