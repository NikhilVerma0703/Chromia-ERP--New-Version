/**
 * Search by Slab Number inside a KPI card's list (30 Nov 2026) — the four
 * Current Status cards of the Recalibration Dashboard and the four of the
 * Trimming Dashboard.
 *
 * A card opened ("Click to View Slabs") lists its own rows in the Records
 * table; this search narrows THOSE rows, and only those, to the slab numbers
 * containing what was typed — a full number or any part of it, capitals or
 * not, the same "contains" Find a Slab's Slab Number uses. The card's count
 * and every other KPI are never narrowed by it. Choosing another card, or
 * closing the card, starts that card's list unsearched.
 *
 * Pure and alias-free: the two boards, their pages and the tests share it.
 */

/** The query-string key the search travels in, beside `view`. */
export const SLAB_SEARCH_PARAM = 'slabSearch';

/** The longest search kept — slab numbers are far shorter. */
const MAX_LENGTH = 80;

/** The typed search as the URL carries it: the first value, trimmed, at most 80 characters. */
export function parseSlabSearch(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
  return raw.trim().slice(0, MAX_LENGTH);
}

/**
 * Does this slab number match the search? A case-blind "contains", so "452"
 * finds 14521 and 4520-A; an empty search matches every slab.
 */
export function matchesSlabSearch(slabNo: string | null | undefined, search: string): boolean {
  const wanted = search.trim().toLowerCase();
  return !wanted || (slabNo ?? '').toLowerCase().includes(wanted);
}

/**
 * A card's rows narrowed by the search, in their order — only ever a subset of
 * the rows handed in, so nothing from another card can appear. No search:
 * every row.
 */
export function searchBySlabNo<T>(rows: readonly T[], slabNoOf: (row: T) => string | null | undefined, search: string): T[] {
  return search.trim() ? rows.filter((row) => matchesSlabSearch(slabNoOf(row), search)) : [...rows];
}
