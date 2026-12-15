import { z } from 'zod';
import {
  CategorySchema,
  CentsSchema,
  ConfidenceSchema,
  DispositionSchema,
  ItemStatusSchema,
  notBlank,
  PHOTO_SLOTS,
  PhotoSlotSchema,
} from './common';

/**
 * Input accepted by the DB layer when creating or replacing an item.
 * Rules (same as the vision schema): strict objects, nullable rather than optional,
 * no transforms or defaults. The DB CHECK constraints repeat the cross-field rules.
 */

export const RotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type Rotation = z.infer<typeof RotationSchema>;

/**
 * Crop as fractions (0–1) of the ROTATED original image, so it is independent of resolution.
 * processed = crop(rotate(original, rotation), crop).
 */
const EPS = 1e-9;
const fraction = z.number().min(0).max(1);
export const CropRectSchema = z
  .strictObject({
    x: fraction,
    y: fraction,
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .refine((r) => r.x + r.width <= 1 + EPS && r.y + r.height <= 1 + EPS, 'crop must lie inside the image');
export type CropRect = z.infer<typeof CropRectSchema>;

const relativePath = notBlank.refine((p) => !/^(file:|\/|[A-Za-z]:)/.test(p), 'must be a relative path');

export const PhotoInputSchema = z.strictObject({
  slot: PhotoSlotSchema,
  /** Untouched capture. Relative to the app document directory: the iOS container path changes between installs. */
  originalPath: relativePath,
  /** Rotated + cropped image, the one shown in the app and sent to the vision model. */
  processedPath: relativePath,
  /** Pixel size of the processed image. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rotation: RotationSchema,
  crop: CropRectSchema.nullable(),
});
export type PhotoInput = z.infer<typeof PhotoInputSchema>;

export const UncertainSpanInputSchema = z.strictObject({
  /** Item field the doubt applies to, e.g. "maker_marks" or "ai_value_high". */
  field: notBlank,
  rawGuess: z.string(),
  reason: notBlank,
  resolved: z.boolean(),
});
export type UncertainSpanInput = z.infer<typeof UncertainSpanInputSchema>;

export const LocationSchema = z.strictObject({
  /** e.g. "Dining Room". */
  room: notBlank,
  /** e.g. "China Cabinet". */
  spot: z.string().nullable(),
});
export type Location = z.infer<typeof LocationSchema>;

export const ItemInputSchema = z
  .strictObject({
    title: notBlank,
    category: CategorySchema,
    description: z.string().nullable(),
    materials: z.string().nullable(),
    eraOrStyle: z.string().nullable(),
    /** Readable maker's marks, hallmarks, signatures or serial numbers. */
    makerMarks: z.string().nullable(),
    conditionNotes: z.string().nullable(),
    locationRoom: z.string().nullable(),
    locationSpot: z.string().nullable(),
    provenance: z.string().nullable(),
    aiValueLowCents: CentsSchema.nullable(),
    aiValueHighCents: CentsSchema.nullable(),
    aiSearchTerms: z.array(notBlank),
    aiConfidence: ConfidenceSchema.nullable(),
    confirmedValueCents: CentsSchema.nullable(),
    /** YYYY-MM-DD. */
    valuationDate: z.iso.date().nullable(),
    disposition: DispositionSchema,
    assignedTo: z.string().nullable(),
    status: ItemStatusSchema,
    /** Stored order. Must be grouped by slot in PHOTO_SLOTS order. */
    photos: z.array(PhotoInputSchema),
    uncertainSpans: z.array(UncertainSpanInputSchema),
  })
  .superRefine((item, ctx) => {
    const low = item.aiValueLowCents;
    const high = item.aiValueHighCents;
    if ((low === null) !== (high === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['aiValueHighCents'],
        message: 'AI value range needs both a low and a high value, or neither',
      });
    } else if (low !== null && high !== null && low > high) {
      ctx.addIssue({ code: 'custom', path: ['aiValueHighCents'], message: 'high value is below low value' });
    }

    const named = item.assignedTo !== null && /\S/.test(item.assignedTo);
    if (item.disposition === 'Assigned' && !named) {
      ctx.addIssue({ code: 'custom', path: ['assignedTo'], message: 'Assigned items need a name' });
    }
    if (item.disposition !== 'Assigned' && item.assignedTo !== null) {
      ctx.addIssue({ code: 'custom', path: ['assignedTo'], message: 'only Assigned items have a name' });
    }

    const hasSpot = item.locationSpot !== null && /\S/.test(item.locationSpot);
    if (hasSpot && (item.locationRoom === null || !/\S/.test(item.locationRoom))) {
      ctx.addIssue({ code: 'custom', path: ['locationRoom'], message: 'a spot needs a room' });
    }

    item.photos.forEach((p, i) => {
      const prev = item.photos[i - 1];
      if (prev && PHOTO_SLOTS.indexOf(p.slot) < PHOTO_SLOTS.indexOf(prev.slot)) {
        ctx.addIssue({
          code: 'custom',
          path: ['photos', i, 'slot'],
          message: `photos must be grouped in slot order (${PHOTO_SLOTS.join(', ')})`,
        });
      }
    });
  });
export type ItemInput = z.infer<typeof ItemInputSchema>;
