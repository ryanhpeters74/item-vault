import type { z } from 'zod';
import { CategorySchema, ConfidenceSchema, DispositionSchema, ItemStatusSchema } from '@/schemas/common';
import { CropRectSchema, ItemInputSchema, type ItemInput } from '@/schemas/item';
import type { SqlParams, SqlValue } from './driver';
import { CorruptDataError } from './errors';
import type { Item, ItemFilters, ItemSummary } from './types';

/** Row shape of the items table. */
export interface ItemRow {
  id: number;
  uuid: string;
  entry_code: string;
  title: string;
  category: string;
  description: string | null;
  materials: string | null;
  era_or_style: string | null;
  maker_marks: string | null;
  condition_notes: string | null;
  location_room: string | null;
  location_spot: string | null;
  provenance: string | null;
  ai_value_low_cents: number | null;
  ai_value_high_cents: number | null;
  ai_search_terms_json: string;
  ai_confidence: string | null;
  confirmed_value_cents: number | null;
  valuation_date: string | null;
  disposition: string;
  assigned_to: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface PhotoRow {
  id: number;
  position: number;
  slot: string;
  original_path: string;
  processed_path: string;
  width: number;
  height: number;
  rotation: number;
  crop_json: string | null;
}

export interface SpanRow {
  id: number;
  position: number;
  field: string;
  raw_guess: string;
  reason: string;
  resolved: number;
}

export type SummaryRow = ItemRow & { thumbnail_path: string | null; open_spans: number };

function parseJson(what: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new CorruptDataError(`${what} is not valid JSON`, { cause });
  }
}

function read<S extends z.ZodType>(what: string, schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new CorruptDataError(`${what}: ${r.error.message}`, { cause: r.error });
  return r.data;
}

/**
 * Rebuilds an Item from its rows and checks it against ItemInputSchema, so a stored value that
 * no longer matches the schema surfaces as CorruptDataError instead of a silently patched value.
 */
export function toItem(row: ItemRow, photos: PhotoRow[], spans: SpanRow[]): Item {
  const candidate = {
    title: row.title,
    category: row.category,
    description: row.description,
    materials: row.materials,
    eraOrStyle: row.era_or_style,
    makerMarks: row.maker_marks,
    conditionNotes: row.condition_notes,
    locationRoom: row.location_room,
    locationSpot: row.location_spot,
    provenance: row.provenance,
    aiValueLowCents: row.ai_value_low_cents,
    aiValueHighCents: row.ai_value_high_cents,
    aiSearchTerms: parseJson(`items ${row.id} ai_search_terms_json`, row.ai_search_terms_json),
    aiConfidence: row.ai_confidence,
    confirmedValueCents: row.confirmed_value_cents,
    valuationDate: row.valuation_date,
    disposition: row.disposition,
    assignedTo: row.assigned_to,
    status: row.status,
    photos: photos.map((p) => ({
      slot: p.slot,
      originalPath: p.original_path,
      processedPath: p.processed_path,
      width: p.width,
      height: p.height,
      rotation: p.rotation,
      crop: p.crop_json === null ? null : read(`item_photos ${p.id} crop`, CropRectSchema, parseJson(`item_photos ${p.id} crop_json`, p.crop_json)),
    })),
    uncertainSpans: spans.map((s) => ({
      field: s.field,
      rawGuess: s.raw_guess,
      reason: s.reason,
      resolved: s.resolved === 1,
    })),
  };
  const input: ItemInput = read(`items ${row.id}`, ItemInputSchema, candidate);
  return {
    ...input,
    id: row.id,
    uuid: row.uuid,
    entryCode: row.entry_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    photos: input.photos.map((p, i) => ({ ...p, id: photos[i]!.id })),
    uncertainSpans: input.uncertainSpans.map((s, i) => ({ ...s, id: spans[i]!.id })),
  };
}

export function toItemSummary(row: SummaryRow): ItemSummary {
  const where = `items ${row.id}`;
  return {
    id: row.id,
    entryCode: row.entry_code,
    title: row.title,
    category: read(`${where} category`, CategorySchema, row.category),
    locationRoom: row.location_room,
    locationSpot: row.location_spot,
    aiValueLowCents: row.ai_value_low_cents,
    aiValueHighCents: row.ai_value_high_cents,
    confirmedValueCents: row.confirmed_value_cents,
    aiConfidence: read(`${where} ai_confidence`, ConfidenceSchema.nullable(), row.ai_confidence),
    disposition: read(`${where} disposition`, DispositionSchema, row.disposition),
    assignedTo: row.assigned_to,
    status: read(`${where} status`, ItemStatusSchema, row.status),
    openSpans: row.open_spans,
    needsReview: row.status === 'needs_review' || row.open_spans > 0,
    thumbnailPath: row.thumbnail_path,
    updatedAt: row.updated_at,
  };
}

/** SELECT list for summaries of items aliased as i. */
export const SUMMARY_COLUMNS = `i.*,
  (SELECT p.processed_path FROM item_photos p WHERE p.item_id = i.id ORDER BY p.position LIMIT 1) AS thumbnail_path,
  (SELECT COUNT(*) FROM uncertain_spans s WHERE s.item_id = i.id AND s.resolved = 0) AS open_spans`;

/** AND-joined WHERE fragments (starting with " AND") for items aliased as i. */
export function filterSql(f: ItemFilters): { sql: string; params: SqlParams } {
  const parts: string[] = [];
  const params: SqlValue[] = [];
  if (f.room !== undefined) {
    parts.push('i.location_room = ? COLLATE NOCASE');
    params.push(f.room);
  }
  if (f.category !== undefined) {
    parts.push('i.category = ?');
    params.push(f.category);
  }
  if (f.disposition !== undefined) {
    parts.push('i.disposition = ?');
    params.push(f.disposition);
  }
  if (f.assignedTo !== undefined) {
    parts.push('i.assigned_to = ? COLLATE NOCASE');
    params.push(f.assignedTo);
  }
  if (f.needsReview === true) {
    parts.push(
      `(i.status = 'needs_review' OR EXISTS (SELECT 1 FROM uncertain_spans s WHERE s.item_id = i.id AND s.resolved = 0))`,
    );
  }
  return { sql: parts.map((p) => ` AND ${p}`).join(''), params };
}
