// The Bay cell of the Finished Goods table, where the Chromia Incharge picks a
// slab's bay (owner, 29 Dec 2026): what its list offers, and what the answer of
// /api/inventory/location means for the one slab. Pure, so node --test reaches it.
import { BAYS } from "./intakeRules.ts";

/** The last choice, in the owner's own words. It takes the slab's bay off. */
export const NO_BAY_LABEL = "--No bay--";

export interface BayChoice { value: string; label: string; hidden?: true }

/** The six choices, in the owner's order. A slab still carrying an older
 *  spelling has it in front, hidden: without it the list would stand on Bay 1,
 *  and picking Bay 1 would change nothing and save nothing. */
export function bayPickChoices(current: string | null | undefined): BayChoice[] {
  const six: BayChoice[] = [...BAYS.map((b) => ({ value: b, label: b })), { value: "", label: NO_BAY_LABEL }];
  const cur = current ?? "";
  return six.some((c) => c.value === cur) ? six : [{ value: cur, label: cur, hidden: true }, ...six];
}

/** null = the slab's record now holds the bay picked; otherwise what to tell the person. */
export function bayPickFailure(ok: boolean, answer: unknown): string | null {
  const a = answer as { error?: unknown; updated?: unknown; unchanged?: unknown; missing?: unknown } | null;
  if (!ok || !a || typeof a !== "object" || a.error) return typeof a?.error === "string" && a.error ? a.error : "the server did not accept it";
  if (Array.isArray(a.missing) && a.missing.length > 0) return "this slab is no longer in the inventory";
  return Number(a.updated) + Number(a.unchanged) === 1 ? null : "the server did not accept it";
}

/** No answer came back: the change may or may not have landed, so it is never called "not saved". */
export const BAY_PICK_NO_ANSWER = "no answer from the server";

/** The words in the cell, and the line over the table, when a pick was not saved or not confirmed. */
export const bayPickNote = (why: string): string => (why === BAY_PICK_NO_ANSWER ? "Not confirmed" : "Not saved");
export function bayPickSentence(slab: number | string, why: string): string {
  return why === BAY_PICK_NO_ANSWER
    ? `Slab ${slab}: no answer from the server, so its new bay may not be saved. Search again to check it.`
    : `Slab ${slab}: the bay was not changed. ${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
}
