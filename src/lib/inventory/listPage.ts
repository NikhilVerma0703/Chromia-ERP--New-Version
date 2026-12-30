// The Inventory slab list, a page at a time (owner, 2026-10-05: "we produced
// more than 1k slabs for batch 1456 — why can I see only 1k"). The list used
// to stop at the first 1,000 matches and tell the reader to narrow the
// filters; a batch of more than 1,000 slabs could not be listed whole at all.
// It now reads a page of 1,000 at a time, says how many match in all, and the
// screen asks for the next page. Pure, so node --test pins the arithmetic.

/** Slabs per page: what a shop-floor tablet renders without stalling. */
export const INVENTORY_PAGE = 1000;

/** Where the next page starts: a whole number from 0, anything else 0. */
export function parseOffset(v: string | null | undefined): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Real slab numbers come first, newest on top; the NB-series legacy slabs
 * (9,000,000 and up) always after them, oldest first. Given how many real
 * slabs match, which part of each run a page at `offset` reads.
 */
export function pageSplit(offset: number, limit: number, realCount: number): {
  real: { skip: number; take: number } | null;
  nb: { skip: number; take: number } | null;
} {
  const off = Math.max(0, Math.floor(offset)), lim = Math.max(0, Math.floor(limit));
  const real = Math.max(0, Math.floor(realCount));
  if (off < real) {
    const take = Math.min(lim, real - off);
    const left = lim - take;
    return { real: { skip: off, take }, nb: left > 0 ? { skip: 0, take: left } : null };
  }
  return { real: null, nb: lim > 0 ? { skip: off - real, take: lim } : null };
}

/**
 * Where the next page starts when slabs may have left the list since it was read. In a search by bay, a slab given
 * another bay in the table is no longer in the server's list, though its row still stands on the screen. Of the `shown`
 * rows, `off` may have left it: counting them would pass over one slab for each. One that had not comes twice.
 */
export const nextPageFrom = (shown: number, off: number): number => Math.max(0, shown - off);

/** How many slabs the list then comes to: the server's count, and the rows that have left it. One the page brought `again` had not. */
export const listTotal = (total: number, off: number, again: number): number => total + Math.max(0, off - again);

/** The line under the table: "1,000 of 1,312 slab(s)". */
export function shownLine(shown: number, total: number | null): string {
  const n = (x: number) => x.toLocaleString("en-IN");
  if (total == null || total <= shown) return `${n(shown)} slab(s).`;
  return `${n(shown)} of ${n(total)} slab(s).`;
}

/** How many the "Show the next …" button reads, or 0 when all are shown. */
export function nextPageSize(shown: number, total: number | null): number {
  if (total == null) return 0;
  return Math.max(0, Math.min(INVENTORY_PAGE, total - shown));
}
