// FINISHED GOODS FOR THE CHROMIA OPERATOR (owner, 29 Dec 2026): six search boxes,
// the table they answer, and one thing to change, a slab's bay. "Everything else
// must remain read-only and unchanged."
//
// It has a page and an address of its own, /chromia/finished-goods and
// /api/chromia/finished-goods. The complete section, /inventory and every route
// under /api/inventory, refuses this login exactly as it did before.
//
// Pure, and .ts on its imports, so node --test and the sidebar can load it. What
// it reads and writes is operatorStock.ts.
import { isChromiaLineOperator } from "../chromia/tier.ts";
import { canSeeInventoryModule } from "./accessRules.ts";
import { BAYS } from "./intakeRules.ts";

/**
 * Is this the Chromia Operator, whose Finished Goods is that page alone?
 *
 * Not a login that has the section itself. gibin@ works in Chromia as a second
 * job and holds the view grant (users.fg_view): that login keeps the full screen,
 * and a grant to look must never turn into a right to change a bay.
 */
export function isFinishedGoodsOperator(user: unknown): boolean {
  return isChromiaLineOperator(user) && !canSeeInventoryModule(user);
}

/** The six search boxes, and the only search keys read from this login. */
export const OPERATOR_FILTERS: readonly string[] = ["design", "batch", "slab", "bay", "grade", "thickness"];

/** The search as it was asked, less every key that is not one of the six: a
 *  customer, a PI, a status or a source put into the address is not read. */
export function operatorSearch(asked: URLSearchParams): URLSearchParams {
  return new URLSearchParams([...asked].filter(([k]) => OPERATOR_FILTERS.includes(k)));
}

export interface BayChange { slab: number; bay: string | null }

/** The one change this login may send: one slab, and one of the five bays or
 *  none. A request holding anything more, another field of the slab included, is
 *  refused whole (null) rather than read in part. */
export function readBayChange(body: unknown): BayChange | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { slab, bay, ...more } = body as Record<string, unknown>;
  if (Object.keys(more).length > 0) return null;
  if (typeof slab !== "number" || !Number.isFinite(slab) || slab <= 0) return null;
  if (bay !== null && !(BAYS as readonly unknown[]).includes(bay)) return null;
  return { slab, bay: bay as string | null };
}
