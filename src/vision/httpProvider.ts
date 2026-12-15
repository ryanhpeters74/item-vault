import { parseExtractionText } from './parseResponse';
import {
  DEFAULT_TIMEOUT_MS,
  type ExtractionMeta,
  type ExtractionRequest,
  type ExtractionResult,
  type ExtractOptions,
  type ProviderKind,
  type VisionProvider,
  type ValidateResult,
  type VisionError,
} from './VisionProvider';

/**
 * Shared plumbing for the HTTP adapters. Each adapter only describes how to build its
 * request and how to read its response (pure functions, unit-tested); this module does the
 * I/O, the timeout/cancel handling and the final Zod validation. Never throws.
 */

export interface HttpCall {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponseLike {
  status: number;
  text: string;
  header(name: string): string | null;
}

export type Interpreted =
  | {
      ok: true;
      /** The model's JSON text, exactly as returned. */
      text: string;
      requestId?: string;
      usage?: ExtractionMeta['usage'];
    }
  | { ok: false; error: VisionError; requestId?: string };

export interface AdapterSpec {
  kind: ProviderKind;
  model: string;
  /** Whether a missing secret is a configuration error . */
  secretRequired: boolean;
  /** Sum of base64 image sizes the provider accepts in one request. */
  maxTotalImageBytes: number;
  /** Base64 size of one image the provider accepts. */
  maxImageBytes: number;
  buildExtract(req: ExtractionRequest, secret: string | null): HttpCall;
  interpretExtract(res: HttpResponseLike): Interpreted;
  buildValidate(secret: string | null): HttpCall;
}

export interface ProviderDeps {
  getSecret(): Promise<string | null>;
  fetch?: typeof fetch;
  now?: () => number;
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status);
}

/** Best-effort human message from a provider's JSON error body; never echoes request data. */
export function errorMessageFromBody(text: string): string {
  try {
    const j = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown };
    if (typeof j.error === 'string') return j.error;
    if (j.error && typeof j.error.message === 'string') return j.error.message;
    if (typeof j.message === 'string') return j.message;
  } catch {
    // not JSON
  }
  const trimmed = text.trim();
  if (trimmed === '') return 'No details were returned.';
  return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed;
}

export function httpError(res: HttpResponseLike): VisionError {
  return {
    kind: 'http',
    status: res.status,
    message: errorMessageFromBody(res.text),
    retryable: isRetryableStatus(res.status),
  };
}

type Sent = { ok: true; res: HttpResponseLike } | { ok: false; error: VisionError };

async function send(
  call: HttpCall,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<Sent> {
  if (signal?.aborted) return { ok: false, error: { kind: 'aborted' } };
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const r = await fetchImpl(call.url, {
      method: call.method,
      headers: call.headers,
      body: call.body,
      signal: controller.signal,
    });
    const text = await r.text();
    return { ok: true, res: { status: r.status, text, header: (n) => r.headers.get(n) } };
  } catch (e) {
    if (timedOut) return { ok: false, error: { kind: 'timeout', timeoutMs } };
    if (signal?.aborted) return { ok: false, error: { kind: 'aborted' } };
    return { ok: false, error: { kind: 'network', message: e instanceof Error ? e.message : String(e) } };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function checkPayload(spec: AdapterSpec, req: ExtractionRequest): VisionError | null {
  let total = 0;
  for (const p of req.photos) {
    const bytes = p.base64.length;
    if (bytes > spec.maxImageBytes) return { kind: 'payload_too_large', bytes, limitBytes: spec.maxImageBytes };
    total += bytes;
  }
  if (total > spec.maxTotalImageBytes) {
    return { kind: 'payload_too_large', bytes: total, limitBytes: spec.maxTotalImageBytes };
  }
  return null;
}

function notConfigured(): VisionError {
  return { kind: 'not_configured', message: 'No Anthropic API key is saved. Add one in Settings.' };
}

export function createHttpProvider(spec: AdapterSpec, deps: ProviderDeps): VisionProvider {
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;

  async function secretOrError(): Promise<{ ok: true; secret: string | null } | { ok: false; error: VisionError }> {
    let secret: string | null;
    try {
      secret = await deps.getSecret();
    } catch (e) {
      return {
        ok: false,
        error: { kind: 'not_configured', message: `Could not read the saved key: ${e instanceof Error ? e.message : String(e)}` },
      };
    }
    if (secret === null && spec.secretRequired) return { ok: false, error: notConfigured() };
    return { ok: true, secret };
  }

  async function extract(req: ExtractionRequest, opts: ExtractOptions = {}): Promise<ExtractionResult> {
    const startMs = now();
    const startedAt = new Date(startMs).toISOString();
    const meta = (extra: Partial<ExtractionMeta> = {}): ExtractionMeta => ({
      providerKind: spec.kind,
      model: spec.model,
      startedAt,
      durationMs: Math.max(0, Math.round(now() - startMs)),
      ...extra,
    });
    const fail = (error: VisionError, raw: string | null, extra?: Partial<ExtractionMeta>): ExtractionResult => ({
      ok: false,
      error,
      raw,
      meta: meta(extra),
    });

    if (req.photos.length === 0) return fail({ kind: 'image_prep', message: 'There are no photos to send.' }, null);
    const tooLarge = checkPayload(spec, req);
    if (tooLarge) return fail(tooLarge, null);

    const s = await secretOrError();
    if (!s.ok) return fail(s.error, null);

    let call: HttpCall;
    try {
      call = spec.buildExtract(req, s.secret);
    } catch (e) {
      return fail({ kind: 'not_configured', message: e instanceof Error ? e.message : String(e) }, null);
    }

    const sent = await send(call, fetchImpl, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, opts.signal);
    if (!sent.ok) return fail(sent.error, null);

    const interpreted = spec.interpretExtract(sent.res);
    if (!interpreted.ok) return fail(interpreted.error, sent.res.text, { requestId: interpreted.requestId });

    const extra = { requestId: interpreted.requestId, usage: interpreted.usage };
    const parsed = parseExtractionText(interpreted.text);
    if (!parsed.ok) return fail(parsed.error, interpreted.text, extra);
    return { ok: true, data: parsed.data, raw: interpreted.text, meta: meta(extra) };
  }

  async function validateConfig(opts: { signal?: AbortSignal } = {}): Promise<ValidateResult> {
    const s = await secretOrError();
    if (!s.ok) return s;
    let call: HttpCall;
    try {
      call = spec.buildValidate(s.secret);
    } catch (e) {
      return { ok: false, error: { kind: 'not_configured', message: e instanceof Error ? e.message : String(e) } };
    }
    const sent = await send(call, fetchImpl, 20_000, opts.signal);
    if (!sent.ok) return sent;
    if (sent.res.status >= 200 && sent.res.status < 300) return { ok: true };
    return { ok: false, error: httpError(sent.res) };
  }

  return { kind: spec.kind, model: spec.model, extract, validateConfig };
}

/** Reads a JSON body for interpreters; a non-JSON 2xx body is itself an error. */
export function parseJsonBody<T>(res: HttpResponseLike): { ok: true; body: T } | { ok: false; error: VisionError } {
  try {
    return { ok: true, body: JSON.parse(res.text) as T };
  } catch (e) {
    return {
      ok: false,
      error: {
        kind: 'invalid_json',
        message: `The provider's response envelope was not JSON: ${e instanceof Error ? e.message : String(e)}`,
      },
    };
  }
}
