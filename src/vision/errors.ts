import type { VisionError } from './VisionProvider';

export interface VisionErrorDescription {
  title: string;
  detail: string;
  /** Whether trying the same request again may help. */
  retryable: boolean;
}

function formatPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return '(whole response)';
  return path
    .map((p, i) => (typeof p === 'number' ? `[${p}]` : i === 0 ? String(p) : `.${String(p)}`))
    .join('');
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** User-facing wording for every error kind. Pure, so it is tested. */
export function describeVisionError(e: VisionError): VisionErrorDescription {
  switch (e.kind) {
    case 'not_configured':
      return { title: 'AI extraction is not set up', detail: e.message, retryable: false };
    case 'image_prep':
      return { title: 'A photo could not be prepared for upload', detail: e.message, retryable: true };
    case 'payload_too_large':
      return {
        title: 'The photos are too large to send',
        detail: `The upload would be ${megabytes(e.bytes)}; this provider accepts up to ${megabytes(e.limitBytes)}. Crop the photos more tightly or use fewer of them.`,
        retryable: false,
      };
    case 'network':
      return { title: 'Could not reach Anthropic', detail: e.message, retryable: true };
    case 'timeout':
      return {
        title: 'Claude took too long',
        detail: `No answer after ${Math.round(e.timeoutMs / 1000)} seconds.`,
        retryable: true,
      };
    case 'aborted':
      return { title: 'Identification cancelled', detail: 'You cancelled the request.', retryable: true };
    case 'http': {
      const auth = e.status === 401 || e.status === 403;
      return {
        title: auth ? 'Anthropic rejected the API key' : `Anthropic returned an error (HTTP ${e.status})`,
        detail: e.message,
        retryable: e.retryable,
      };
    }
    case 'refusal':
      return { title: 'The model declined to identify this item', detail: e.message, retryable: false };
    case 'truncated':
      return { title: 'The response was cut off before it was complete', detail: e.message, retryable: true };
    case 'invalid_json':
      return { title: 'The response was not valid JSON', detail: e.message, retryable: true };
    case 'schema_mismatch': {
      const lines = e.issues.slice(0, 8).map((i) => `${formatPath(i.path)}: ${i.message}`);
      const more = e.issues.length > 8 ? `\n…and ${e.issues.length - 8} more` : '';
      return {
        title: 'The response did not match the item format',
        detail: lines.join('\n') + more,
        retryable: true,
      };
    }
  }
}
