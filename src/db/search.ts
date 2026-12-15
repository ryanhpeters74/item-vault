import type { SqlExecutor } from './driver';
import { filterSql, SUMMARY_COLUMNS, toItemSummary, type SummaryRow } from './rows';
import type { ItemFilters, ItemSummary } from './types';

/**
 * Turns free text typed by the user into a safe FTS5 MATCH expression.
 * Only letter/digit runs survive, each quoted and prefix-matched, joined by implicit AND.
 * So FTS5 operators (AND, OR, NOT, NEAR, quotes, parentheses, column filters) in the input
 * are always treated as plain words, never as query syntax.
 * Returns null if nothing searchable remains.
 */
export function buildFtsQuery(text: string): string | null {
  const tokens = text.normalize('NFC').match(/[\p{L}\p{N}]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

/**
 * bm25 column weights, in items_fts column order:
 * entry_code, title, category, description, details, location, provenance, search_terms.
 */
const BM25 = 'bm25(items_fts, 10.0, 8.0, 3.0, 2.0, 2.0, 3.0, 1.0, 2.0)';

export async function searchItems(
  ex: SqlExecutor,
  text: string,
  { limit = 100, ...filters }: ItemFilters & { limit?: number } = {},
): Promise<ItemSummary[]> {
  const query = buildFtsQuery(text);
  if (query === null) return [];
  const f = filterSql(filters);
  const rows = await ex.all<SummaryRow>(
    `SELECT ${SUMMARY_COLUMNS} FROM items_fts
     JOIN items i ON i.id = items_fts.rowid
     WHERE items_fts MATCH ?${f.sql}
     ORDER BY ${BM25}, i.id
     LIMIT ?`,
    [query, ...f.params, limit],
  );
  return rows.map(toItemSummary);
}
