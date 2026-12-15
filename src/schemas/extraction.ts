import { z } from 'zod';
import { CategorySchema, ConfidenceSchema, notBlank } from './common';

/**
 * Contract for what the vision model must return for one item (all of its photos in one request).
 *
 * Rules:
 * - strictObject everywhere: an unknown key is a validation error, never silently stripped.
 * - nullable, never optional: every key must be present, even when its value is null.
 * - No transforms or coercion: the validated value is exactly what the model returned.
 * - Values are a conservative triage RANGE in whole US dollars, never a single appraisal.
 */

export const ExtractedUncertainSpanSchema = z.strictObject({
  /** Field the doubt applies to, e.g. "maker_marks", "era_or_style", "value_high_usd". */
  field: notBlank,
  raw_guess: z.string(),
  reason: notBlank,
});

const dollars = z.number().int().nonnegative();

export const ItemExtractionSchema = z
  .strictObject({
    title: notBlank,
    category: CategorySchema,
    description: notBlank,
    materials: z.string().nullable(),
    era_or_style: z.string().nullable(),
    /** Maker's marks, hallmarks, signatures, serial numbers exactly as read. Null if none are readable. */
    maker_marks: z.string().nullable(),
    condition_notes: z.string().nullable(),
    value_low_usd: dollars,
    value_high_usd: dollars,
    /** 2–3 concise queries for eBay / auction sold listings. */
    search_terms: z.array(notBlank).min(2).max(3),
    /** Overall confidence in the identification and the value range. */
    confidence: ConfidenceSchema,
    uncertain_spans: z.array(ExtractedUncertainSpanSchema),
  })
  .superRefine((x, ctx) => {
    if (x.value_low_usd > x.value_high_usd) {
      ctx.addIssue({ code: 'custom', path: ['value_high_usd'], message: 'value_high_usd is below value_low_usd' });
    }
  });

export type ItemExtraction = z.infer<typeof ItemExtractionSchema>;
export type ExtractedUncertainSpan = z.infer<typeof ExtractedUncertainSpanSchema>;
