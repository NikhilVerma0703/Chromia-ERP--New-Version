// Finished-goods inventory search. Filters: design (colour), batch, thickness,
// grade, slab number, bay, status. Gated to inventory roles.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "@/lib/prisma";
import { inventoryReadGate, isInventoryAdmin, hidesSlabCustomers, withoutSlabCustomerParams, withoutSlabCustomer } from "@/lib/inventory/access";
import { sweepExpiredReservations } from "@/lib/inventory/finishedSlab";
import { buildInventoryWhere, approvedOnlyWhere, getUnapprovedSlabNumbers } from "@/lib/inventory/searchWhere";
import { sqftFromIn, sqmFromIn } from "@/lib/commercial/measure";
import { CATALOGUE_COLOURS } from "@/lib/catalogue/colours";
import { buildDesignResolver } from "@/lib/inventory/designSuggest";
import { upkeep } from "@/lib/viewAsServer";
import { INVENTORY_PAGE, pageSplit, parseOffset } from "@/lib/inventory/listPage";
import { readPrinted } from "@/lib/chromia/printed";

const db = prisma as any;
// ONE FORMULA, IMPORTED. This route used to carry its own copy
// (lengthIn * widthIn / 144), which is how Finished Goods came to print 75.16
// for a slab the packing list of the same shipment printed as 75.076.

function withDerived(r: any) {
  const sqft = sqftFromIn(r.lengthIn ?? 0, r.widthIn ?? 0);
  const ageDays = r.firstSeenAt ? Math.max(0, Math.floor((Date.now() - new Date(r.firstSeenAt).getTime()) / 86400000)) : null;
  return { ...r, sqft, sqm: sqmFromIn(r.lengthIn ?? 0, r.widthIn ?? 0), ageDays };
}

export async function GET(request: Request) {
  const g = await inventoryReadGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  try {
    // Lapsed PI holds -> AVAILABLE before we report. This is the one write
    // behind inventoryReadGate, and the gate's own comment in
    // src/lib/inventory/access.ts is where it is argued for and where it has to
    // stay named: the clock picks the rows, not the caller, so a view-grant
    // login triggers it and cannot aim it. Nothing else in this handler writes,
    // and nothing added to it may. It runs during a "View as" too (upkeep): see
    // inventoryReadGate's comment for why that login must not be spared it.
    await upkeep(() => sweepExpiredReservations());
    // Sales (PI) is not shown whose a slab is (accessRules hidesSlabCustomers):
    // its PI and customer filters are dropped, and the two columns read empty.
    const hideCustomers = hidesSlabCustomers(g.user);
    const asked = new URL(request.url).searchParams;
    const searchParams = hideCustomers ? withoutSlabCustomerParams(asked) : asked;
    let where: any = await buildInventoryWhere(searchParams);
    // Unapproved stock is ADMIN-only, and only when explicitly requested.
    const showPending = searchParams.get("pending") === "1" && (await isInventoryAdmin());
    // AND THE SCREEN IS TOLD WHAT IT IS NOT BEING SHOWN. The gate hides any slab
    // whose design+batch Sales has not approved — every source, not just this
    // one — and it used to do it in silence: a filter could match 21 slabs and
    // list 16 with nothing to say the other 5 existed. That silence is what
    // made "Entered by hand does not show all the slabs I entered by hand" look
    // like a broken filter. The count rides back in a header so the response
    // body stays the bare array every caller already parses.
    let withheld = 0;
    if (!showPending) {
      const pending = await getUnapprovedSlabNumbers(false);
      if (pending.length) {
        // AND, never a spread (the code review of 20 Oct 2026, FG-6). The spread
        // put `slabNumber: { in: pending }` OVER the slab-number search
        // buildInventoryWhere had already put there, so searching one approved
        // slab printed "412 more slabs match these filters but are not listed"
        // — every unapproved slab in the yard, under a search for one.
        withheld = await db.finishedSlab.count({ where: { AND: [where, { slabNumber: { in: pending } }] } });
        where = await approvedOnlyWhere(where, { pending });
      }
    }

    // Real slab numbers first (newest on top); NB-series legacy slabs
    // (9,000,000+, no original number) always sort to the BOTTOM.
    // A PAGE AT A TIME (lib/inventory/listPage): `offset` says where this page
    // starts, and X-Total-Count how many match in all, so the screen can say
    // "1,000 of 1,312" and fetch the rest instead of stopping at 1,000.
    const NB_FLOOR = 9000000;
    const offset = parseOffset(searchParams.get("offset"));
    const total: number = await db.finishedSlab.count({ where });
    let rows;
    if (where.slabNumber !== undefined) {
      rows = await db.finishedSlab.findMany({ where, orderBy: { slabNumber: "desc" }, skip: offset, take: INVENTORY_PAGE });
    } else {
      const realWhere = { ...where, slabNumber: { lt: NB_FLOOR } };
      const nbWhere = { ...where, slabNumber: { gte: NB_FLOOR } };
      const split = pageSplit(offset, INVENTORY_PAGE, await db.finishedSlab.count({ where: realWhere }));
      const real = split.real
        ? await db.finishedSlab.findMany({ where: realWhere, orderBy: { slabNumber: "desc" }, skip: split.real.skip, take: split.real.take })
        : [];
      const nb = split.nb
        ? await db.finishedSlab.findMany({ where: nbWhere, orderBy: { slabNumber: "asc" }, skip: split.nb.skip, take: split.nb.take })
        : [];
      rows = [...real, ...nb];
    }
    // display canonical design names (merged variants show their correct name)
    const aliasRows: any[] = await db.designAlias.findMany({ select: { variant: true, canonical: true } }).catch(() => []);
    // Folded, not an exact lookup — the same rule Slabs by design uses, so a
    // slab reads the same design name on both screens.
    const resolveDesign = buildDesignResolver(
      aliasRows as any[],
      [...CATALOGUE_COLOURS.map((c: any) => c.name), ...(aliasRows as any[]).map((a: any) => a.canonical)],
    );
    rows = rows.map((r: any) => (r.design ? { ...r, design: resolveDesign(r.design) } : r));
    // A slab Chromia printed reads as its printed design, the stone under it (lib/chromia/printed-rules; the owner,
    // 12 Dec 2026). readPrinted never throws: a failed read leaves the rows as they were.
    const prints = await readPrinted(rows.map((r: any) => Number(r.slabNumber)));
    if (prints.size) {
      rows = rows.map((r: any) => {
        const p = prints.get(Number(r.slabNumber));
        return p ? { ...r, baseDesign: r.design ?? null, design: p.design, chromiaName: p.chromiaName } : r;
      });
    }
    return Response.json(rows.map(withDerived).map((r: any) => (hideCustomers ? withoutSlabCustomer(r) : r)), {
      headers: { "X-Withheld-Unapproved": String(withheld), "X-Total-Count": String(total) },
    });
  } catch (e) {
    console.error("Inventory search error:", e);
    return Response.json([], { status: 500 });
  }
}
