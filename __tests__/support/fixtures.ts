import type { PhotoSlot } from '@/schemas/common';
import type { ItemExtraction } from '@/schemas/extraction';
import type { HttpResponseLike } from '@/vision/httpProvider';
import type { PhotoImage } from '@/vision/VisionProvider';

export function sampleExtraction(): ItemExtraction {
  return {
    title: 'Sterling silver serving spoon',
    category: 'Collectibles',
    description: 'Large serving spoon with a floral repoussé handle.',
    materials: 'Sterling silver',
    era_or_style: 'Art Nouveau, c. 1900–1910',
    maker_marks: 'Lion passant, anchor, date letter partly worn',
    condition_notes: 'Light surface scratches',
    value_low_usd: 40,
    value_high_usd: 120,
    search_terms: ['Birmingham sterling serving spoon floral sold', 'Art Nouveau silver spoon lion anchor'],
    confidence: 'medium',
    uncertain_spans: [{ field: 'maker_marks', raw_guess: 'date letter "c"?', reason: 'mark worn; a clearer close-up would settle the year' }],
  };
}

const SLOTS: PhotoSlot[] = ['overall', 'mark_or_serial', 'receipt_or_detail'];

export function samplePhotos(n = 2, base64 = 'QUJD'): PhotoImage[] {
  return Array.from({ length: n }, (_, index) => ({
    index,
    slot: SLOTS[Math.min(index, SLOTS.length - 1)]!,
    mimeType: 'image/jpeg' as const,
    base64,
    width: 1200,
    height: 1600,
  }));
}

export function response(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponseLike {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    text: typeof body === 'string' ? body : JSON.stringify(body),
    header: (n) => lower[n.toLowerCase()] ?? null,
  };
}

export interface RecordedFetch {
  fetch: typeof fetch;
  calls: { url: string; init: RequestInit }[];
}

/** A fetch stub answering every call with the given status/body. */
export function stubFetch(status: number, body: unknown, headers: Record<string, string> = {}): RecordedFetch {
  const calls: RecordedFetch['calls'] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
  return { fetch: f, calls };
}
