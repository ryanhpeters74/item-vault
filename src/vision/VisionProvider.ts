import type { z } from 'zod';
import type { PhotoSlot } from '@/schemas/common';
import type { ItemExtraction } from '@/schemas/extraction';

/**
 * The contract a vision adapter (src/vision/providers/*) implements. Only Anthropic ships;
 * another provider would be one more adapter behind this interface.
 */

export type ProviderKind = 'anthropic';

export interface PhotoImage {
  /** 0-based; the order the photos are shown to the model. */
  index: number;
  /** What the photo shows, so the model knows which one carries the mark or serial. */
  slot: PhotoSlot;
  mimeType: 'image/jpeg' | 'image/png';
  /** Base64 image data, no data: prefix and no line breaks. */
  base64: string;
  width: number;
  height: number;
}

export interface ExtractionRequest {
  /** Every photo of ONE item, in slot order. At least one. */
  photos: readonly PhotoImage[];
}

export interface ExtractOptions {
  signal?: AbortSignal;
  /** Default DEFAULT_TIMEOUT_MS. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 180_000;

export type VisionError =
  | { kind: 'not_configured'; message: string }
  | { kind: 'image_prep'; message: string }
  | { kind: 'payload_too_large'; bytes: number; limitBytes: number }
  | { kind: 'network'; message: string }
  | { kind: 'timeout'; timeoutMs: number }
  | { kind: 'aborted' }
  | { kind: 'http'; status: number; message: string; retryable: boolean }
  | { kind: 'refusal'; message: string }
  | { kind: 'truncated'; message: string }
  | { kind: 'invalid_json'; message: string }
  | { kind: 'schema_mismatch'; issues: z.core.$ZodIssue[] };

export type VisionErrorKind = VisionError['kind'];

export interface ExtractionMeta {
  providerKind: ProviderKind;
  model: string;
  /** ISO-8601. */
  startedAt: string;
  durationMs: number;
  requestId?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
}

export type ExtractionResult =
  | { ok: true; data: ItemExtraction; raw: string; meta: ExtractionMeta }
  | { ok: false; error: VisionError; raw: string | null; meta: ExtractionMeta };

export type ValidateResult = { ok: true } | { ok: false; error: VisionError };

export interface VisionProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  /** Never throws: every failure is a typed ExtractionResult. No hidden retries. */
  extract(req: ExtractionRequest, opts?: ExtractOptions): Promise<ExtractionResult>;
  /** Cheap key/model check for the Settings screen. Never throws. */
  validateConfig(opts?: { signal?: AbortSignal }): Promise<ValidateResult>;
}
