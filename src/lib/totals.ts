/**
 * Value totals for a set of items. A confirmed value, when present, replaces the AI range
 * for that item. Pure; shared by the catalog and the exports.
 */

export interface Valued {
  aiValueLowCents: number | null;
  aiValueHighCents: number | null;
  confirmedValueCents: number | null;
}

export interface ValueTotals {
  count: number;
  /** Sum over items with a confirmed value. */
  confirmedCents: number;
  confirmedCount: number;
  /** Estimated range over every valued item: confirmed value, else the AI range. */
  lowCents: number;
  highCents: number;
  /** Items with neither a confirmed value nor an AI range. */
  unvaluedCount: number;
}

export function valueTotals(items: readonly Valued[]): ValueTotals {
  const t: ValueTotals = { count: items.length, confirmedCents: 0, confirmedCount: 0, lowCents: 0, highCents: 0, unvaluedCount: 0 };
  for (const i of items) {
    if (i.confirmedValueCents !== null) {
      t.confirmedCents += i.confirmedValueCents;
      t.confirmedCount += 1;
      t.lowCents += i.confirmedValueCents;
      t.highCents += i.confirmedValueCents;
    } else if (i.aiValueLowCents !== null && i.aiValueHighCents !== null) {
      t.lowCents += i.aiValueLowCents;
      t.highCents += i.aiValueHighCents;
    } else {
      t.unvaluedCount += 1;
    }
  }
  return t;
}
