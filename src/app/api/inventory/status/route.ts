// Slab lifecycle actions: reserve (PI hold, 7-day default expiry) / release /
// pack / dispatch / return. Gated to inventory roles; only ADMIN may override
// the reservation expiry. Invalid transitions are skipped, never forced.
// Body: { slabs: number[], action, pi?, customer?, expiryDays? }
/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import { inventoryGate, isFinishedGoodsAdmin, isInventoryAdmin, SLABS_ONLY_ROLES } from "@/lib/inventory/access";
import { changeSlabStatus, DEFAULT_RESERVATION_DAYS, type StatusAction } from "@/lib/inventory/finishedSlab";
import { getUnapprovedSlabNumbers } from "@/lib/inventory/searchWhere";
import { holdReferencesFor, packingListHolding } from "@/lib/commercial/inventory-bridge";

const MAX_SLABS = 500;
const optText = z.preprocess(
  (v) => { const t = String(v ?? "").trim().slice(0, 120); return t === "" ? null : t; },
  z.string().nullable()
);
const bodySchema = z.object({
  action: z.enum(["reserve", "release", "pack", "dispatch", "return", "cts", "uncts"]),
  slabs: z.array(z.coerce.number().finite().positive())
    .min(1, "No slabs selected")
    .max(MAX_SLABS, `Max ${MAX_SLABS} slabs per action`)
    .transform((a) => [...new Set(a)]),
  pi: optText.optional().default(null),
  customer: optText.optional().default(null),
  expiryDays: z.unknown().optional(),
});

export async function POST(request: Request) {
  const g = await inventoryGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  try {
    const raw = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
    const body: any = parsed.data;
    const action = body.action;
    // SLABS_ONLY (Commercial) is refused every lifecycle action EXCEPT cts and its inverse
    // uncts. Dispatching is theirs to do, but only through /api/inventory/dispatch, which
    // requires the PI, customer and invoice file this route does not ask for -- letting
    // them dispatch here would be a way around that. Marking cut-to-size records no sale,
    // so it needs none of it.
    //
    // uncts is admitted for a specific reason: CTS is not in dispatch.from, so a slab that
    // enters it can only leave via release -- which Commercial is refused, and which would
    // also let them clear other people's PI holds. A role that can enter a state must be
    // able to leave it, so it gets the narrow inverse instead of the broad action.
    //
    // Checked AFTER parsing so the action is known, and before anything is written.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (SLABS_ONLY_ROLES.has(String((g.user as any)?.role ?? "")) && action !== "cts" && action !== "uncts")
      return Response.json({ error: "Not available for this login" }, { status: 403 });
    let slabs: number[] = body.slabs;
    if (!(await isInventoryAdmin())) {
      const unapproved = new Set(await getUnapprovedSlabNumbers(true));
      slabs = slabs.filter((n: number) => !unapproved.has(n));
      if (!slabs.length) return Response.json({ error: "Selected slabs are not available" }, { status: 400 });
    }
    const pi = body.pi;
    const customer = body.customer;
    if (action === "reserve" && !pi && !customer)
      return Response.json({ error: "Reserve needs a PI and/or customer" }, { status: 400 });

    // Only Admin may override the default hold; everyone else gets 7 days.
    // (Only meaningful for reserve — ignored for other actions.)
    let expiryDays = DEFAULT_RESERVATION_DAYS;
    if (action === "reserve" && body.expiryDays !== undefined && body.expiryDays !== null && String(body.expiryDays).trim() !== "") {
      const isAdminUser = isFinishedGoodsAdmin(g.user);
      const rawDays = Number(body.expiryDays);
      if (!Number.isFinite(rawDays) || rawDays < 1) return Response.json({ error: "Hold must be a whole number of days (1–365)" }, { status: 400 });
      const days = Math.min(365, Math.max(1, Math.round(rawDays)));
      if (days !== DEFAULT_RESERVATION_DAYS && !isAdminUser)
        return Response.json({ error: "Only Admin can change the 7-day hold" }, { status: 403 });
      expiryDays = days;
    }

    const by = (g.user as any)?.name ?? (g.user as any)?.username ?? null;
    // A dispatch here asks whose hold each slab is under, like every dispatch
    // (the code review of 20 Oct 2026, FG-2; the owner: a slab held for another
    // PI is always refused). The PI's whole order is what it owns — an order's
    // slabs sit under its number, its enquiry's and its PI's — and the packing
    // list that packed a slab says whose a PI-less packed slab is. With the PI
    // box left empty a held slab goes under its own hold, as it always did
    // (nothing is relabelled), unless a different customer is typed; a slab on
    // a commercial packing list does not, since its row carries no PI to keep.
    // A release or cts asks it too (code review 27 Oct 2026, E2E-32): a slab
    // packed on a commercial list is taken off that list first, or the list
    // keeps naming a slab no longer in its crate and cannot be dispatched.
    const holdRefs = action === "dispatch" ? await holdReferencesFor(pi) : undefined;
    const packedOn = action === "dispatch" || action === "release" || action === "cts" ? packingListHolding : undefined;
    // A hand pack on this page packs what it always did: a CHROMIA slab is packed by a packing list alone, which
    // asks first that Chromia has finished it (grading TRANSITIONS.pack, owner, 12 Dec 2026).
    const onlyFrom = action === "pack" ? ["AVAILABLE", "RESERVED", "RETURNED"] : undefined;
    const res = await changeSlabStatus(slabs, action as StatusAction, { pi, customer, expiryDays, by, holdRefs, packedOn, ...(onlyFrom ? { onlyFrom } : {}) });
    return Response.json(res);
  } catch (e) {
    console.error("Inventory status error:", e);
    return Response.json({ error: "Action failed" }, { status: 500 });
  }
}
