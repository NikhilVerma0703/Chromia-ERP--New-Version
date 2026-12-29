// The order of the Finished Goods table as the Chromia operator reads it
// (operatorRules.ts). Its headings sort the way the main table's do
// (InventoryDashboard slabSort and displayRows). Pure, so a test can run it.

export type SlabSortKey =
  | "slabNumber" | "design" | "batchNumber" | "slabThickness" | "grade" | "polishType"
  | "bayNumber" | "frameNumber" | "sqft" | "ageDays" | "status";
export interface SlabSort { k: SlabSortKey; d: 1 | -1 }
type Sortable = Record<SlabSortKey, string | number | null>;

/** From here up a number stands for an old slab that had none ("NB"). */
export const NB_FLOOR = 9_000_000;

/** A press on a heading sorts by it alone: up, then down, then not at all. With
 *  Shift it adds a level, or turns that level round. */
export function nextSorts(cur: readonly SlabSort[], k: SlabSortKey, add: boolean): SlabSort[] {
  const i = cur.findIndex((s) => s.k === k);
  if (add) return i < 0 ? [...cur, { k, d: 1 }] : cur.map((s, j) => (j === i ? { k, d: s.d === 1 ? -1 : 1 } : s));
  if (i === 0 && cur.length === 1) return cur[0].d === 1 ? [{ k, d: -1 }] : [];
  return [{ k, d: 1 }];
}

const text = new Intl.Collator(undefined, { numeric: true });

/** As the server lists them: the newest number first, the NB slabs last. */
function listed(a: Sortable, b: Sortable): number {
  const x = Number(a.slabNumber), y = Number(b.slabNumber);
  if ((x >= NB_FLOOR) !== (y >= NB_FLOOR)) return x >= NB_FLOOR ? 1 : -1;
  return x >= NB_FLOOR ? x - y : y - x;
}

/** The slabs in the order asked for: a blank goes last whichever way a column is
 *  sorted, and slabs that are equal stay as the server lists them. */
export function inOrder<T extends Sortable>(slabs: readonly T[], sorts: readonly SlabSort[]): T[] {
  return [...slabs].sort((a, b) => {
    for (const { k, d } of sorts) {
      const x = a[k], y = b[k];
      if (x === null && y === null) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : text.compare(String(x), String(y));
      if (c) return d * c;
    }
    return listed(a, b);
  });
}
