import { z } from 'zod';
import type { ItemFilters } from '@/db/types';
import { CategorySchema, DispositionSchema } from '@/schemas/common';

/**
 * What the Catalog tab is showing: the search text plus filters. Passed to the export
 * screen as route params, so "export this view" gets exactly the same items.
 */
export interface CatalogView {
  query: string;
  filters: ItemFilters;
}

export type ViewParams = Partial<Record<'q' | 'room' | 'category' | 'disposition' | 'assignedTo' | 'needsReview', string>>;

export function viewToParams({ query, filters: f }: CatalogView): ViewParams {
  const p: ViewParams = {};
  if (query.trim() !== '') p.q = query.trim();
  if (f.room !== undefined) p.room = f.room;
  if (f.category !== undefined) p.category = f.category;
  if (f.disposition !== undefined) p.disposition = f.disposition;
  if (f.assignedTo !== undefined) p.assignedTo = f.assignedTo;
  if (f.needsReview === true) p.needsReview = '1';
  return p;
}

const text = z.string().regex(/\S/);
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Route params back to a view. Anything malformed is dropped rather than guessed at. */
export function viewFromParams(params: Record<string, string | string[] | undefined>): CatalogView {
  const filters: ItemFilters = {};
  const room = text.safeParse(one(params.room));
  if (room.success) filters.room = room.data;
  const category = CategorySchema.safeParse(one(params.category));
  if (category.success) filters.category = category.data;
  const disposition = DispositionSchema.safeParse(one(params.disposition));
  if (disposition.success) filters.disposition = disposition.data;
  const assignedTo = text.safeParse(one(params.assignedTo));
  if (assignedTo.success) filters.assignedTo = assignedTo.data;
  if (one(params.needsReview) === '1') filters.needsReview = true;
  const q = text.safeParse(one(params.q));
  return { query: q.success ? q.data.trim() : '', filters };
}

export function isWholeCatalog(view: CatalogView): boolean {
  return view.query === '' && Object.keys(view.filters).length === 0;
}

/** Human description of a view, e.g. "Room: Attic · Assigned to Anna", or null for everything. */
export function describeView({ query, filters: f }: CatalogView): string | null {
  const parts = [
    f.room !== undefined ? `Room: ${f.room}` : null,
    f.category !== undefined ? `Category: ${f.category}` : null,
    f.assignedTo !== undefined ? `Assigned to ${f.assignedTo}` : null,
    f.disposition !== undefined ? `Disposition: ${f.disposition}` : null,
    f.needsReview ? 'Needs review' : null,
    query !== '' ? `Search: “${query}”` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}
