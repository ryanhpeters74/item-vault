/** US dollar amounts as typed by a person ↔ integer cents. Pure. */

export type ParsedDollars = { ok: true; cents: number | null } | { ok: false; message: string };

/**
 * Accepts "1250", "1,250", "$1,250.5", "1250.50". Blank → null. Rejects negatives,
 * more than two decimals and anything else, rather than guessing.
 */
export function parseDollars(text: string): ParsedDollars {
  if (text.trim() === '') return { ok: true, cents: null };
  const t = text.trim().replace(/^\$\s*/, '');
  if (!/^(\d{1,3}(,\d{3})*|\d+)(\.\d{0,2})?$/.test(t)) {
    return { ok: false, message: 'Enter a dollar amount such as 1250 or 1,250.50' };
  }
  const [whole, frac = ''] = t.replace(/,/g, '').split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(cents)) return { ok: false, message: 'That amount is too large' };
  return { ok: true, cents };
}

/** Cents → editable text without separators: 125050 → "1250.50", 125000 → "1250", null → "". */
export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  const whole = Math.floor(cents / 100);
  const frac = cents % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}

/** Display: 125050 → "$1,250.50", 125000 → "$1,250". */
export function formatUsd(cents: number): string {
  const whole = Math.floor(cents / 100).toLocaleString('en-US');
  const frac = cents % 100;
  return frac === 0 ? `$${whole}` : `$${whole}.${String(frac).padStart(2, '0')}`;
}

/** "$40–$120", or "$50" when low equals high. */
export function formatUsdRange(lowCents: number, highCents: number): string {
  return lowCents === highCents ? formatUsd(lowCents) : `${formatUsd(lowCents)}–${formatUsd(highCents)}`;
}
