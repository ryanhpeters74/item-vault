import type { PhotoSlot } from '@/schemas/common';

/** User-facing names for photo slots. */
export const SLOT_LABELS: Record<PhotoSlot, string> = {
  overall: 'Overall',
  mark_or_serial: 'Mark / serial',
  receipt_or_detail: 'Receipt / detail',
};

export const SLOT_HINTS: Record<PhotoSlot, string> = {
  overall: 'The whole item, front on, in good light.',
  mark_or_serial: 'Close-up of a maker’s mark, hallmark, signature, label or serial number.',
  receipt_or_detail: 'A receipt, certificate, or a detail such as damage or a pattern.',
};
