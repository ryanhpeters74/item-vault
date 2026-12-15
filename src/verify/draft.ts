import type { Category, Confidence, Disposition } from '@/schemas/common';
import type { ItemExtraction } from '@/schemas/extraction';
import { ItemInputSchema, type ItemInput, type Location, type PhotoInput } from '@/schemas/item';
import type { Item } from '@/db/types';
import { centsToInput, parseDollars } from '@/lib/money';

/**
 * The verification form's state: every field as the text the user edits, plus the model's
 * uncertain spans. Pure, so it is unit-tested; the screen only renders it.
 */

export const TEXT_FIELDS = [
  'title',
  'description',
  'materials',
  'eraOrStyle',
  'makerMarks',
  'conditionNotes',
  'locationRoom',
  'locationSpot',
  'provenance',
  'aiValueLow',
  'aiValueHigh',
  'aiSearchTerms',
  'confirmedValue',
  'valuationDate',
  'assignedTo',
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];
export type DraftField = TextField | 'category' | 'disposition';

export interface DraftSpan {
  key: string;
  /** As reported by the model, e.g. "maker_marks". */
  field: string;
  rawGuess: string;
  reason: string;
  resolved: boolean;
}

export type ItemDraft = Record<TextField, string> & {
  category: Category | null;
  disposition: Disposition;
  /** The model's overall confidence; null for manual entry. Not editable. */
  aiConfidence: Confidence | null;
  spans: DraftSpan[];
};

export type DraftAction =
  | { type: 'set'; field: TextField; value: string }
  | { type: 'setCategory'; value: Category }
  | { type: 'setDisposition'; value: Disposition }
  | { type: 'setLocation'; location: Location }
  | { type: 'setSpanResolved'; key: string; resolved: boolean };

export function draftReducer(d: ItemDraft, a: DraftAction): ItemDraft {
  switch (a.type) {
    case 'set':
      return { ...d, [a.field]: a.value };
    case 'setCategory':
      return { ...d, category: a.value };
    case 'setDisposition':
      return { ...d, disposition: a.value };
    case 'setLocation':
      return { ...d, locationRoom: a.location.room, locationSpot: a.location.spot ?? '' };
    case 'setSpanResolved':
      return { ...d, spans: d.spans.map((s) => (s.key === a.key ? { ...s, resolved: a.resolved } : s)) };
  }
}

function blankDraft(location: Location | null): ItemDraft {
  const text = Object.fromEntries(TEXT_FIELDS.map((f) => [f, ''])) as Record<TextField, string>;
  return {
    ...text,
    locationRoom: location?.room ?? '',
    locationSpot: location?.spot ?? '',
    category: null,
    disposition: 'Undecided',
    aiConfidence: null,
    spans: [],
  };
}

/** Manual entry, pre-filled with the sticky location. */
export function emptyDraft(location: Location | null): ItemDraft {
  return blankDraft(location);
}

/** Seeds the form from the model's answer. The location comes from the sticky last location. */
export function draftFromExtraction(x: ItemExtraction, location: Location | null): ItemDraft {
  return {
    ...blankDraft(location),
    title: x.title,
    category: x.category,
    description: x.description,
    materials: x.materials ?? '',
    eraOrStyle: x.era_or_style ?? '',
    makerMarks: x.maker_marks ?? '',
    conditionNotes: x.condition_notes ?? '',
    aiValueLow: String(x.value_low_usd),
    aiValueHigh: String(x.value_high_usd),
    aiSearchTerms: x.search_terms.join('\n'),
    aiConfidence: x.confidence,
    spans: x.uncertain_spans.map((s, i) => ({
      key: `s${i}`,
      field: s.field,
      rawGuess: s.raw_guess,
      reason: s.reason,
      resolved: false,
    })),
  };
}

/** For editing a saved item. */
export function draftFromItem(item: Item): ItemDraft {
  return {
    title: item.title,
    description: item.description ?? '',
    materials: item.materials ?? '',
    eraOrStyle: item.eraOrStyle ?? '',
    makerMarks: item.makerMarks ?? '',
    conditionNotes: item.conditionNotes ?? '',
    locationRoom: item.locationRoom ?? '',
    locationSpot: item.locationSpot ?? '',
    provenance: item.provenance ?? '',
    aiValueLow: centsToInput(item.aiValueLowCents),
    aiValueHigh: centsToInput(item.aiValueHighCents),
    aiSearchTerms: item.aiSearchTerms.join('\n'),
    confirmedValue: centsToInput(item.confirmedValueCents),
    valuationDate: item.valuationDate ?? '',
    assignedTo: item.assignedTo ?? '',
    category: item.category,
    disposition: item.disposition,
    aiConfidence: item.aiConfidence,
    spans: item.uncertainSpans.map((s, i) => ({
      key: `s${i}`,
      field: s.field,
      rawGuess: s.rawGuess,
      reason: s.reason,
      resolved: s.resolved,
    })),
  };
}

/** Model field names (snake_case, possibly indexed like "search_terms[1]") → form field. */
const SPAN_FIELD_MAP: Record<string, DraftField> = {
  title: 'title',
  category: 'category',
  description: 'description',
  materials: 'materials',
  era_or_style: 'eraOrStyle',
  maker_marks: 'makerMarks',
  condition_notes: 'conditionNotes',
  value_low_usd: 'aiValueLow',
  value_high_usd: 'aiValueHigh',
  search_terms: 'aiSearchTerms',
};

export function spanTarget(field: string): DraftField | null {
  const base = field.trim().replace(/\[\d+\]$/, '');
  return SPAN_FIELD_MAP[base] ?? null;
}

export function openSpansFor(d: ItemDraft, field: DraftField): DraftSpan[] {
  return d.spans.filter((s) => !s.resolved && spanTarget(s.field) === field);
}

export function openSpanCount(d: ItemDraft): number {
  return d.spans.filter((s) => !s.resolved).length;
}

/** Field → message. "form" holds errors not tied to one field. */
export type DraftErrors = Partial<Record<DraftField | 'form', string>>;

const nullIfBlank = (s: string) => (/\S/.test(s) ? s.trim() : null);

/** Schema field → form field, where the names differ. */
const ISSUE_FIELD: Record<string, DraftField> = {
  aiValueLowCents: 'aiValueLow',
  aiValueHighCents: 'aiValueHigh',
  confirmedValueCents: 'confirmedValue',
};

/**
 * Validates the form and builds the DB input. Status is "verified" once every uncertain
 * span is resolved, else "needs_review" so the item stays flagged in the catalog.
 */
export function toItemInput(
  d: ItemDraft,
  photos: PhotoInput[],
): { ok: true; input: ItemInput } | { ok: false; errors: DraftErrors } {
  const errors: DraftErrors = {};
  const money = (field: 'aiValueLow' | 'aiValueHigh' | 'confirmedValue'): number | null => {
    const r = parseDollars(d[field]);
    if (!r.ok) {
      errors[field] = r.message;
      return null;
    }
    return r.cents;
  };
  const low = money('aiValueLow');
  const high = money('aiValueHigh');
  const confirmed = money('confirmedValue');
  if (d.category === null) errors.category = 'Choose a category';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const candidate = {
    title: d.title.trim(),
    category: d.category,
    description: nullIfBlank(d.description),
    materials: nullIfBlank(d.materials),
    eraOrStyle: nullIfBlank(d.eraOrStyle),
    makerMarks: nullIfBlank(d.makerMarks),
    conditionNotes: nullIfBlank(d.conditionNotes),
    locationRoom: nullIfBlank(d.locationRoom),
    locationSpot: nullIfBlank(d.locationSpot),
    provenance: nullIfBlank(d.provenance),
    aiValueLowCents: low,
    aiValueHighCents: high,
    aiSearchTerms: d.aiSearchTerms
      .split('\n')
      .map((t) => t.trim())
      .filter((t) => t.length > 0),
    aiConfidence: d.aiConfidence,
    confirmedValueCents: confirmed,
    valuationDate: nullIfBlank(d.valuationDate),
    disposition: d.disposition,
    assignedTo: d.disposition === 'Assigned' ? nullIfBlank(d.assignedTo) : null,
    status: openSpanCount(d) === 0 ? 'verified' : 'needs_review',
    photos,
    uncertainSpans: d.spans.map((s) => ({ field: s.field, rawGuess: s.rawGuess, reason: s.reason, resolved: s.resolved })),
  };

  const parsed = ItemInputSchema.safeParse(candidate);
  if (parsed.success) return { ok: true, input: parsed.data };
  for (const issue of parsed.error.issues) {
    const head = String(issue.path[0] ?? '');
    const field: DraftField | 'form' =
      ISSUE_FIELD[head] ?? ((TEXT_FIELDS as readonly string[]).includes(head) || head === 'category' ? (head as DraftField) : 'form');
    errors[field] ??= field === 'valuationDate' ? 'Use the form YYYY-MM-DD, e.g. 2026-12-15' : issue.message;
  }
  return { ok: false, errors };
}

/** Today as YYYY-MM-DD in local time, for the valuation date's "Today" button. */
export function todayIso(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${day}`;
}
