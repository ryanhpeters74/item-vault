import { z } from 'zod';

/**
 * Value lists shared by the DB CHECK constraints (src/db/migrations/0001_init.ts),
 * the item schema and the vision schema. Stored exactly as shown, so CSV exports read naturally.
 */

export const notBlank = z.string().regex(/\S/, 'must not be blank');

export const CATEGORIES = [
  'Furniture',
  'Jewelry',
  'Art',
  'Tools',
  'Glassware/China',
  'Collectibles',
  'Electronics',
  'Documents',
  'Other',
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

export const DISPOSITIONS = ['Undecided', 'Assigned', 'Sell', 'Donate', 'Discard'] as const;
export const DispositionSchema = z.enum(DISPOSITIONS);
export type Disposition = z.infer<typeof DispositionSchema>;

/** Photo slots, in display and storage order. */
export const PHOTO_SLOTS = ['overall', 'mark_or_serial', 'receipt_or_detail'] as const;
export const PhotoSlotSchema = z.enum(PHOTO_SLOTS);
export type PhotoSlot = z.infer<typeof PhotoSlotSchema>;

export const CONFIDENCES = ['high', 'medium', 'low'] as const;
export const ConfidenceSchema = z.enum(CONFIDENCES);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const ITEM_STATUSES = ['needs_review', 'verified'] as const;
export const ItemStatusSchema = z.enum(ITEM_STATUSES);
export type ItemStatus = z.infer<typeof ItemStatusSchema>;

/** Money is stored as whole US cents to avoid floating-point drift in totals. */
export const CentsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

/** Human-readable label code, e.g. P-001. Assigned by the DB layer, never typed in. */
export const ENTRY_CODE_PATTERN = /^P-\d{3,}$/;
export const EntryCodeSchema = z.string().regex(ENTRY_CODE_PATTERN, 'must look like P-001');

export function formatEntryCode(n: number): string {
  if (!Number.isSafeInteger(n) || n < 1) throw new RangeError(`Invalid entry number ${n}`);
  return `P-${String(n).padStart(3, '0')}`;
}

/** SQL list literal for CHECK constraints, e.g. ('a', 'b'). Values are constants, never user input. */
export function sqlList(values: readonly string[]): string {
  return `(${values.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ')})`;
}
