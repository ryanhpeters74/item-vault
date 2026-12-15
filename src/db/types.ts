import type { Category, Confidence, Disposition, ItemStatus } from '@/schemas/common';
import type { ItemInput, PhotoInput, UncertainSpanInput } from '@/schemas/item';

export type Photo = PhotoInput & { id: number };
export type UncertainSpan = UncertainSpanInput & { id: number };

/** A stored item: everything in ItemInput plus identity and timestamps. */
export interface Item extends Omit<ItemInput, 'photos' | 'uncertainSpans'> {
  id: number;
  uuid: string;
  entryCode: string;
  createdAt: string;
  updatedAt: string;
  photos: Photo[];
  uncertainSpans: UncertainSpan[];
}

/** One row of the catalog list. */
export interface ItemSummary {
  id: number;
  entryCode: string;
  title: string;
  category: Category;
  locationRoom: string | null;
  locationSpot: string | null;
  aiValueLowCents: number | null;
  aiValueHighCents: number | null;
  confirmedValueCents: number | null;
  aiConfidence: Confidence | null;
  disposition: Disposition;
  assignedTo: string | null;
  status: ItemStatus;
  /** Uncertain spans not yet resolved. */
  openSpans: number;
  /** Status is needs_review or any doubt is still open. */
  needsReview: boolean;
  /** Processed path of the first photo, if any. */
  thumbnailPath: string | null;
  updatedAt: string;
}

export interface ItemFilters {
  /** Exact room match, case-insensitive. */
  room?: string;
  category?: Category;
  disposition?: Disposition;
  /** Exact assigned-to match, case-insensitive. */
  assignedTo?: string;
  /** Only items flagged needs_review or with an unresolved uncertain span. */
  needsReview?: boolean;
}
