// Commercial dispatch: mark selected slabs DISPATCHED with PI + customer and an
// invoice file (stored in the DB). COMMERCIAL and ADMIN only. Multipart form:
// slabs (JSON array), pi, customer, invoice (file — required for Commercial).
//
// THE INVOICE ROW IS WRITTEN FIRST (the code review of 20 Oct 2026, FG-3). It
// used to be inserted after changeSlabStatus had already committed every slab,
// one statement each and outside any transaction. If that insert failed — a
// dropped connection, a statement timeout on the bytea — the route answered
// 500 "Dispatch failed", the person retried, every slab was now DISPATCHED and
// therefore skipped, `updated` was 0, and the invoice was never stored: the
// slabs had shipped with no invoice and fg_dispatch_invoice has no other
// writer, so nothing in the app could attach one later.
//
// Now the file is stored before anything moves, carrying the slabs ASKED for.
// A failure there moves nothing and the retry starts clean. After the dispatch
// the row is narrowed to the slabs that actually went (dispatchInvoice
// .slabsDispatched), or deleted when none did — the old "no orphans" rule, kept.
// If the dispatch itself throws part way, the row is narrowed to what finished
// goods says went out under this PI. One interactive transaction was the other
// option, and the review names why not: up to 500 per-slab writes plus a bytea
// insert inside one transaction is how it times out.
//
// THE FILE IS AT MOST 4 MB (FG-8, dispatchInvoice.MAX_INVOICE_BYTES): the
// platform refuses a larger body before this route runs.
//
// THE FILE GOES THROUGH THE FILE STORE (lib/fileStore; the owner, 24 Nov 2026,
// files to Cloudflare R2). With FILE_STORE_MODE unset the row holds the same
// bytes in the same column as before, plus the file's SHA-256; in dual mode R2
// holds a checked copy as well, in r2 mode R2 alone (the database keeps the
// bytes whenever R2 refused them, so an upload is never lost). The row id is
// chosen before the file is stored, because the object's key is named after it.
//
// A SLAB HELD FOR ANOTHER PI IS REFUSED (FG-2; the owner, 20 Oct 2026: always,
// admins included). changeSlabStatus asks; this route supplies every reference
// the typed PI's order goes by (inventory-bridge.holdReferencesFor), so an
// order's own slabs held under its number or enquiry still dispatch under its
// PI number — and the packing list that packed a slab (packingListHolding), so
// a slab a commercial list packed from open stock, which carries no PI, goes
// only under that list's order.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "@/lib/prisma";
import { inventoryGate, isFinishedGoodsAdmin } from "@/lib/inventory/access";
import { changeSlabStatus, type StatusChangeResult } from "@/lib/inventory/finishedSlab";
import { getUnapprovedSlabNumbers } from "@/lib/inventory/searchWhere";
import { INVOICE_TOO_LARGE, invoiceTooLarge, slabsDispatched } from "@/lib/inventory/dispatchInvoice";
import { holdReferencesFor, packingListHolding } from "@/lib/commercial/inventory-bridge";
import { isCommercialRole } from "@/lib/rbac";
import { deleteStoredObjects, prepareStoredFile } from "@/lib/fileStore/store";

const db = prisma as any;
const MIMES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/**
 * Make the stored invoice describe what shipped: narrowed to `dispatched`, or
 * removed when nothing went. Returns the id when a row remains, null when it was
 * removed. Best-effort: the slabs have already moved (or not) by the time this
 * runs, so a failure here is logged rather than turned into a failed dispatch —
 * the row then still names every slab that was asked for, which over-covers
 * but never strands a shipped slab without its invoice.
 */
async function settleInvoice(invoiceId: string, requested: readonly number[], dispatched: readonly number[]): Promise<string | null> {
  try {
    if (!dispatched.length) {
      // RETURNING the key: the R2 copy of exactly the row that went, read in the
      // same statement that removed it. The statement commits on its own, so the
      // key is handed to the file store only once the row is gone, and the file
      // store keeps the object (lib/fileStore/store.ts deleteStoredObjects): only
      // the admin's left-over check removes it. A key is never shared between
      // rows (rules.ts objectKey names it after this row's id), and a row from
      // before R2 returns null, which names nothing.
      const gone: Array<{ data_r2_key: string | null }> = await db.$queryRaw`DELETE FROM fg_dispatch_invoice WHERE id = ${invoiceId} RETURNING data_r2_key`;
      await deleteStoredObjects(gone.map((r) => r.data_r2_key));
      return null;
    }
    if (dispatched.length !== requested.length) {
      await db.$executeRaw`UPDATE fg_dispatch_invoice SET slab_numbers = ${[...dispatched]} WHERE id = ${invoiceId}`;
    }
    return invoiceId;
  } catch (e) {
    console.error("[inventory] dispatch invoice", invoiceId, "not narrowed to the slabs that went — it still lists all", requested.length, "asked for:", e);
    return invoiceId;
  }
}

export async function POST(request: Request) {
  const g = await inventoryGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  const role = String((g.user as any)?.role ?? "");
  if (!isFinishedGoodsAdmin(g.user) && !isCommercialRole(role))
    return Response.json({ error: "Only Commercial or Admin can dispatch" }, { status: 403 });
  try {
    const fd = await request.formData();
    const slabs: number[] = (() => {
      try { return [...new Set((JSON.parse(String(fd.get("slabs") ?? "[]")) as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0))]; }
      catch { return []; }
    })();
    const pi = String(fd.get("pi") ?? "").trim().slice(0, 120);
    const customer = String(fd.get("customer") ?? "").trim().slice(0, 200);
    const file = fd.get("invoice");
    if (slabs.length === 0) return Response.json({ error: "No slabs selected" }, { status: 400 });
    if (slabs.length > 500) return Response.json({ error: "Max 500 slabs per dispatch" }, { status: 400 });
    if (!isFinishedGoodsAdmin(g.user)) {
      const unapproved = new Set(await getUnapprovedSlabNumbers(true));
      const filtered = slabs.filter((n) => !unapproved.has(n));
      if (!filtered.length) return Response.json({ error: "Selected slabs are not available" }, { status: 400 });
      slabs.length = 0; slabs.push(...filtered);
    }
    if (!pi) return Response.json({ error: "PI number is required" }, { status: 400 });
    if (!customer) return Response.json({ error: "Customer name is required" }, { status: 400 });
    const hasFile = file instanceof File && file.size > 0;
    if (!hasFile && isCommercialRole(role)) return Response.json({ error: "Attach the invoice file" }, { status: 400 });
    if (hasFile) {
      const f = file as File;
      if (invoiceTooLarge(f.size)) return Response.json({ error: INVOICE_TOO_LARGE }, { status: 400 });
      if (!MIMES.has(f.type)) return Response.json({ error: "Invoice must be a PDF or image" }, { status: 400 });
    }
    const by = (g.user as any)?.name ?? null;
    const holdRefs = await holdReferencesFor(pi);

    // FIRST the file, carrying the slabs asked for (FG-3, the header).
    let invoiceId: string | null = null;
    if (hasFile) {
      const f = file as File;
      invoiceId = "inv" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      // The id first, then the store (the header): `stored.bytes` is the file
      // itself unless R2 alone holds it. A failed INSERT after an R2 write leaves
      // an object no row names; it is NOT removed here, because a failure reported
      // after the row committed would then lose the file, and the owner's page
      // finds a leftover object (lib/fileStore/mover.ts).
      const stored = await prepareStoredFile("fg_dispatch_invoice.data", invoiceId, Buffer.from(await f.arrayBuffer()), f.type);
      const buf = stored.bytes;
      await db.$executeRaw`INSERT INTO fg_dispatch_invoice (id, pi, customer, filename, mime, data_r2_key, data_sha256, data, slab_numbers, dispatched_by)
        VALUES (${invoiceId}, ${pi}, ${customer}, ${f.name.slice(0, 200)}, ${f.type}, ${stored.key}, ${stored.sha256}, ${buf}, ${slabs}, ${by})`;
    }

    let res: StatusChangeResult;
    try {
      res = await changeSlabStatus(slabs, "dispatch", { pi, customer, holdRefs, packedOn: packingListHolding, by, source: isCommercialRole(role) ? "Commercial dispatch" : "Dispatch" });
    } catch (e) {
      // Stopped part way: some slabs may have gone. The row is narrowed to what
      // finished goods now says has left under this PI, so the file stays on
      // every slab that shipped and comes off every one still in the yard. A
      // read that fails too leaves the row naming all of them — over-covering,
      // never stranding a shipped slab without its invoice.
      if (invoiceId) {
        const gone: Array<{ slabNumber: number }> = await db.finishedSlab.findMany({
          where: { slabNumber: { in: slabs }, status: "DISPATCHED", reservedForPi: pi },
          select: { slabNumber: true },
        }).catch(() => slabs.map((n) => ({ slabNumber: n })));
        await settleInvoice(invoiceId, slabs, gone.map((r) => Number(r.slabNumber)));
      }
      throw e;
    }
    // Then the row is made to say what shipped, or removed if nothing did.
    if (invoiceId) invoiceId = await settleInvoice(invoiceId, slabs, slabsDispatched(slabs, res));
    return Response.json({ ...res, invoiceId });
  } catch (e) {
    console.error("Dispatch error:", e);
    return Response.json({ error: "Dispatch failed" }, { status: 500 });
  }
}
