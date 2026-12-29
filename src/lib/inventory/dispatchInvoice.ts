// The Finished Goods dispatch invoice — the PURE half: how big a file may be,
// what the person is told when it is too big, and which slabs the stored file
// ends up covering. Imports nothing, so node --test reaches it directly
// (tests/fgSlabGuards.test.ts) and the "use client" dashboard can share the
// very constant the route enforces instead of a copy that drifts.

/**
 * THE LIMIT IS THE PLATFORM'S, NOT OURS (the code review of 20 Oct 2026, FG-8).
 *
 * The route used to accept 8 MB. Vercel refuses a function request body over
 * about 4.5 MB before the route runs (the slab-intake form compresses its two
 * photos for the same cap — SlabIntakeForm, PhotoField), so a 6 MB scanned
 * invoice never reached the check that would have named it: the platform
 * answered 413 with a page that is not JSON, and the dashboard printed
 * "Dispatch failed." with nothing saying the file was the problem. 4 MB leaves
 * room for the slab list, the PI, the customer and the multipart framing.
 */
export const MAX_INVOICE_BYTES = 4 * 1024 * 1024;

/** The sentence for a file over the limit — the same words from the route, the
 *  browser's own check and a platform 413. */
export const INVOICE_TOO_LARGE =
  "Invoice file too large (max 4 MB) — compress the PDF or scan it at a lower resolution, then dispatch again. Nothing was dispatched.";

export function invoiceTooLarge(size: number): boolean {
  return Number.isFinite(size) && size > MAX_INVOICE_BYTES;
}

/**
 * WHAT THE DASHBOARD SAYS WHEN A DISPATCH DID NOT GO.
 *
 * The route's own JSON error when there is one. A 413 is the platform's body
 * cap (FG-8 above) and is said as such. Any other answer that is not JSON — a
 * timeout page, a gateway error — keeps the generic sentence, with the status
 * so it can be reported; it is NOT called "too large", because a timeout after
 * the slabs moved is a different problem with a different fix.
 */
export function dispatchFailureMessage(status: number, body: unknown): string {
  const err = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (typeof err === "string" && err.trim()) return err;
  if (status === 413) return INVOICE_TOO_LARGE;
  return status ? `Dispatch failed (HTTP ${status}).` : "Dispatch failed.";
}

/**
 * THE SLABS A DISPATCH ACTUALLY MOVED, in the order they were asked for: the
 * requested list minus what changeSlabStatus could not find and what it skipped.
 * The dispatch invoice row is written BEFORE the slabs move (FG-3) carrying the
 * requested list, and narrowed to this afterwards.
 */
export function slabsDispatched(
  requested: readonly number[],
  res: { missing: readonly number[]; skipped: ReadonlyArray<{ slab: number }> },
): number[] {
  const gone = new Set<number>([...res.missing.map(Number), ...res.skipped.map((x) => Number(x.slab))]);
  return requested.filter((n) => !gone.has(Number(n)));
}

/**
 * WHAT THE DASHBOARD SAYS AFTER A DISPATCH THE ROUTE ANSWERED (the code review
 * of 20 Oct 2026, FG-2, after the first review of the fix).
 *
 * This branch printed only "Dispatched 0 slab(s); 3 skipped." Before FG-2 a
 * skip here was rare — a cut mark, a status changed underneath — but since
 * then it is how every refusal of a slab held or packed for another order
 * reaches a Commercial user, and the reason ("held for PI ORD-9, not PI-7",
 * "packed on PL/26-27/N0003 for ORD-B") is the only thing that says which PI
 * to type or which list the slab belongs to. So the first three reasons are
 * named, as the status-route branch beside it already does, and a dispatch
 * that moved nothing says so instead of reading like a success.
 */
export function dispatchResultMessage(d: {
  updated?: unknown;
  skipped?: ReadonlyArray<{ slab: unknown; reason: unknown }> | null;
  missing?: ReadonlyArray<unknown> | null;
  invoiceId?: unknown;
}): string {
  const updated = Number(d.updated) || 0;
  const skipped = d.skipped ?? [];
  const missing = d.missing ?? [];
  const why = skipped.length
    ? ` (${skipped.slice(0, 3).map((x) => `#${x.slab}: ${x.reason}`).join("; ")}${skipped.length > 3 ? "…" : ""})`
    : "";
  const notFound = missing.length ? `; ${missing.length} not in inventory` : "";
  if (updated === 0) {
    // The route removes the stored file when nothing went (FG-3); its id comes
    // back only when that best-effort removal failed, and then this is not said.
    return `Nothing was dispatched` + (skipped.length ? ` — ${skipped.length} slab(s) refused${why}` : "") + notFound + "."
      + (d.invoiceId ? "" : " No invoice was stored.");
  }
  return `Dispatched ${updated} slab(s)` + (skipped.length ? `; ${skipped.length} skipped${why}` : "") + notFound
    + (d.invoiceId ? " · invoice attached" : "") + ".";
}
