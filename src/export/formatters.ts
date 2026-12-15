import type { Item } from '@/db/types';
import { SLOT_LABELS } from '@/lib/labels';
import { formatUsd, formatUsdRange } from '@/lib/money';
import { valueTotals, type ValueTotals } from '@/lib/totals';
import { BACKUP_FORMAT, BACKUP_VERSION, BackupSchema, type Backup } from '@/schemas/backup';
import type { ItemInput, Location } from '@/schemas/item';

/** Pure export formatters (no I/O; tested). Thumbnails arrive already loaded as data: URIs. */

const entryNumber = (code: string) => Number(code.slice(2));

/** Label order: P-002 before P-010. */
export function byEntryCode<T extends { entryCode: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => entryNumber(a.entryCode) - entryNumber(b.entryCode));
}

/** A stored item back to the input shape (no database ids). */
export function itemToInput(item: Item): ItemInput {
  const { id: _id, uuid: _uuid, entryCode: _code, createdAt: _c, updatedAt: _u, photos, uncertainSpans, ...fields } = item;
  return {
    ...fields,
    aiSearchTerms: [...fields.aiSearchTerms],
    photos: photos.map(({ id: _pid, ...p }) => ({ ...p, crop: p.crop ? { ...p.crop } : null })),
    uncertainSpans: uncertainSpans.map(({ id: _sid, ...s }) => ({ ...s })),
  };
}

// ---------------------------------------------------------------- CSV

/** Plain dollars with cents ("1250.00"), so spreadsheets read the column as numbers. */
export function centsToDollars(cents: number | null): string {
  if (cents === null) return '';
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

export const CSV_COLUMNS: readonly (readonly [string, (i: Item) => string | null])[] = [
  ['entry_code', (i) => i.entryCode],
  ['title', (i) => i.title],
  ['category', (i) => i.category],
  ['location_room', (i) => i.locationRoom],
  ['location_spot', (i) => i.locationSpot],
  ['maker_marks', (i) => i.makerMarks],
  ['condition_notes', (i) => i.conditionNotes],
  ['ai_value_low', (i) => centsToDollars(i.aiValueLowCents)],
  ['ai_value_high', (i) => centsToDollars(i.aiValueHighCents)],
  ['confirmed_value', (i) => centsToDollars(i.confirmedValueCents)],
  ['valuation_date', (i) => i.valuationDate],
  ['disposition', (i) => i.disposition],
  ['assigned_to', (i) => i.assignedTo],
  ['provenance', (i) => i.provenance],
  ['status', (i) => i.status],
];

/** RFC 4180: quote a field holding a comma, quote, CR or LF; double any quotes inside. */
export function csvField(value: string | null): string {
  if (value === null) return '';
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const CRLF = '\r\n';
/** Byte-order mark: without it, Excel on Windows reads UTF-8 as the local code page. */
export const UTF8_BOM = '﻿';

export function itemsToCsv(items: readonly Item[]): string {
  const header = CSV_COLUMNS.map(([name]) => name).join(',');
  const rows = byEntryCode(items).map((item) => CSV_COLUMNS.map(([, get]) => csvField(get(item))).join(','));
  return UTF8_BOM + [header, ...rows].join(CRLF) + CRLF;
}

// ---------------------------------------------------------------- JSON

/** The full-catalog backup, validated against BackupSchema before it is written. */
export function buildBackup(
  items: readonly Item[],
  { exportedAt, lastEntryNumber, lastLocation }: { exportedAt: string; lastEntryNumber: number; lastLocation: Location | null },
): Backup {
  return BackupSchema.parse({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    lastEntryNumber,
    lastLocation,
    items: byEntryCode(items).map((i) => ({
      uuid: i.uuid,
      entryCode: i.entryCode,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      item: itemToInput(i),
    })),
  });
}

export function backupToJson(backup: Backup): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

// ---------------------------------------------------------------- PDF (HTML for expo-print)

export interface RoomGroup {
  /** null: items with no room recorded. */
  room: string | null;
  items: Item[];
  totals: ValueTotals;
}

/** Rooms alphabetically (case-insensitive, as the catalog groups them), unplaced items last. */
export function groupByRoom(items: readonly Item[]): RoomGroup[] {
  const groups = new Map<string, { room: string | null; items: Item[] }>();
  for (const item of byEntryCode(items)) {
    const key = item.locationRoom === null ? '' : item.locationRoom.toLocaleLowerCase();
    const g = groups.get(key) ?? { room: item.locationRoom, items: [] };
    g.items.push(item);
    groups.set(key, g);
  }
  return [...groups.values()]
    .sort((a, b) => (a.room === null ? 1 : b.room === null ? -1 : a.room.localeCompare(b.room, undefined, { sensitivity: 'base' })))
    .map((g) => ({ ...g, totals: valueTotals(g.items) }));
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** "Est. $40–$120 · Confirmed $85 (3 of 5)" with the same rules as the Catalog tab. */
export function describeTotals(t: ValueTotals): string {
  const parts: string[] = [`${t.count} item${t.count === 1 ? '' : 's'}`];
  if (t.lowCents + t.highCents > 0) parts.push(`est. ${formatUsdRange(t.lowCents, t.highCents)}`);
  if (t.confirmedCount > 0) parts.push(`confirmed ${formatUsd(t.confirmedCents)} (${t.confirmedCount} item${t.confirmedCount === 1 ? '' : 's'})`);
  if (t.unvaluedCount > 0) parts.push(`${t.unvaluedCount} unvalued`);
  return parts.join(' · ');
}

function valueText(i: Item): string | null {
  const ai =
    i.aiValueLowCents !== null && i.aiValueHighCents !== null
      ? `AI estimate ${formatUsdRange(i.aiValueLowCents, i.aiValueHighCents)}`
      : null;
  const confirmed =
    i.confirmedValueCents !== null
      ? `Confirmed ${formatUsd(i.confirmedValueCents)}${i.valuationDate ? ` (${i.valuationDate})` : ''}`
      : null;
  const parts = [confirmed, ai].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Multiline text as HTML: escaped, line breaks kept. */
const multiline = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>');

function field(label: string, value: string | null): string {
  if (value === null || value.trim() === '') return '';
  return `<div class="field"><span class="label">${escapeHtml(label)}:</span> ${multiline(value)}</div>`;
}

function itemHtml(i: Item, thumbnail: string | undefined): string {
  const first = i.photos[0];
  const photo =
    thumbnail !== undefined
      ? `<img class="thumb" src="${thumbnail}" alt="${escapeHtml(first ? SLOT_LABELS[first.slot] : 'Photo')}">`
      : `<div class="thumb none">${i.photos.length > 0 ? 'Photo unavailable' : 'No photo'}</div>`;
  const open = i.uncertainSpans.filter((s) => !s.resolved).length;
  const review = i.status === 'needs_review' || open > 0;
  const fate = i.disposition === 'Assigned' ? `Assigned to ${i.assignedTo ?? ''}` : i.disposition;
  return `<div class="item">
  ${photo}
  <div class="body">
    <div class="head"><span class="code">${escapeHtml(i.entryCode)}</span> ${escapeHtml(i.title)}${
      review ? ' <span class="review">Needs review</span>' : ''
    }</div>
    <div class="meta">${escapeHtml([i.category, i.locationSpot].filter(Boolean).join(' · '))}</div>
    ${field('Maker’s marks', i.makerMarks)}
    ${field('Description', i.description)}
    ${field('Materials', i.materials)}
    ${field('Era / style', i.eraOrStyle)}
    ${field('Condition', i.conditionNotes)}
    ${field('Value', valueText(i))}
    ${field('Disposition', fate)}
    ${field('Provenance', i.provenance)}
  </div>
</div>`;
}

const CSS = `
  @page { margin: 14mm; }
  body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #222; font-size: 10.5pt; }
  h1 { font-size: 20pt; margin: 0 0 2pt; }
  h2 { font-size: 14pt; margin: 16pt 0 2pt; border-bottom: 1px solid #999; padding-bottom: 2pt; page-break-after: avoid; }
  .sub, .totals { color: #555; margin: 2pt 0; }
  .item { display: flex; gap: 10pt; padding: 8pt 0; border-bottom: 1px solid #ddd; page-break-inside: avoid; }
  .thumb { width: 90pt; height: 90pt; object-fit: cover; border-radius: 4pt; flex: none; background: #eee; }
  .thumb.none { display: flex; align-items: center; justify-content: center; color: #888; font-size: 8pt; text-align: center; }
  .body { flex: 1; min-width: 0; }
  .head { font-size: 12pt; font-weight: 600; }
  .code { color: #8a5a00; font-weight: 800; }
  .review { color: #9a6700; border: 1px solid #9a6700; border-radius: 3pt; font-size: 8pt; padding: 0 3pt; font-weight: 700; }
  .meta { color: #555; margin-bottom: 3pt; }
  .field { margin: 1pt 0; overflow-wrap: anywhere; }
  .label { color: #555; font-weight: 600; }
`;

/**
 * The printable catalog, grouped by room. thumbnails: item id → JPEG data: URI (Android's
 * print renderer does not load file:// images reliably, so they are embedded).
 */
export function itemsToHtml(
  items: readonly Item[],
  {
    title,
    subtitle,
    generatedOn,
    thumbnails,
  }: { title: string; subtitle: string | null; generatedOn: string; thumbnails: ReadonlyMap<number, string> },
): string {
  const groups = groupByRoom(items);
  const sections = groups
    .map(
      (g) => `<h2>${escapeHtml(g.room ?? 'No room recorded')}</h2>
<p class="totals">${escapeHtml(describeTotals(g.totals))}</p>
${g.items.map((i) => itemHtml(i, thumbnails.get(i.id))).join('\n')}`,
    )
    .join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${CSS}</style></head>
<body>
<h1>${escapeHtml(title)}</h1>
${subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : ''}
<p class="sub">Generated ${escapeHtml(generatedOn)}. AI values are rough secondhand estimates, not appraisals.</p>
<p class="totals"><strong>${escapeHtml(describeTotals(valueTotals(items)))}</strong></p>
${sections}
</body></html>`;
}
