// Shared by the inventory filter UI (a client component) and buildInventoryWhere (server).
// Deliberately its own module: searchWhere.ts imports Prisma, so a "use client" file
// cannot import from it, and duplicating the literal is exactly the hand-sync drift the
// data-driven filter work exists to remove.

/** Filter value meaning "this column IS NULL" — 922 slabs have no grade, 3,525 no bay. */
export const NONE = "__none__";

/** Fold the spelling variations of one customer name onto a single key.
 *
 *  `customer` is free text typed at dispatch time, and the same customer is in the column
 *  under several spellings: "Surfaces by Pacific" (390 slabs), "SURFACES BY PACIFIC" (41)
 *  and "Surfaces by Pacific," (582) are one customer with 1,013 slabs. Matching the raw
 *  string exactly would answer "show me this customer" with a third of their stock, which
 *  is the same failure the design filter uses DesignAlias to avoid.
 *
 *  Deliberately conservative: case, surrounding whitespace, runs of internal whitespace,
 *  and trailing dots/commas only. It will not merge two genuinely different names. */
export const customerKey = (s: string): string =>
  s.trim().replace(/[.,\s]+$/, "").replace(/\s+/g, " ").toLowerCase();

// ───────────── SEVERAL PICKS IN ONE FILTER BOX (owner, 17 Nov 2026) ─────────────
// "make these filters multiple select": the eight pick-lists of the Finished
// Goods slab table (PI, customer, bay, grade, mark, thickness, status, source)
// take several values each. Any of the picked values matches (OR inside a box);
// the boxes still narrow each other (AND between boxes).
//
// ON THE SCREEN a box's picks are ONE string, joined by MULTI_SEP, so the filter
// state keeps its shape ({ grade: "A" } is still a filter, and every card or
// link that sets one value still works). ON THE WIRE the key is sent once per
// pick (?grade=A&grade=B), never comma-joined: a customer is stored as
// "Surfaces by Pacific," and a comma list would cut that name in two.
/** Joins the picks of one box. A control character no name, bay or grade holds. */
export const MULTI_SEP = "\u001f";
/** The filters that take several values. The text boxes (colour, batch, slab) do not. */
export const MULTI_FILTER_KEYS: readonly string[] = ["pi", "customer", "bay", "grade", "mark", "thickness", "status", "source"];

/** The picks a box holds, in the order held, each once. */
export function splitMulti(v: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of String(v ?? "").split(MULTI_SEP)) { const t = part.trim(); if (t && !out.includes(t)) out.push(t); }
  return out;
}
/** The one string a box holds for these picks. */
export const joinMulti = (list: readonly string[]): string => splitMulti(list.join(MULTI_SEP)).join(MULTI_SEP);

/** The query string of a set of filters: a box with several picks sends its key once per pick. */
export function filterParams(filters: Record<string, string>): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (!v) continue;
    if (MULTI_FILTER_KEYS.includes(k)) for (const one of splitMulti(v)) p.append(k, one);
    else p.set(k, v);
  }
  return p;
}
