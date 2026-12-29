// Excel export of the Slabs search — same filters as the table, for ADMIN, the
// Commercial roles and the finished-goods view grant (accessRules.mayExportSlabs;
// owner, 13 Oct 2026).
//
// On the read gate because the handler only reads; mayExportSlabs under it is
// what decides the audience, so Finance and Accounts get the table on screen
// and not the spreadsheet, as they always have. Unapproved stock (?pending=1)
// stays ADMIN's, as on the list route, so the sheet never shows more than the
// table.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "@/lib/prisma";
import { inventoryReadGate, isInventoryAdmin, mayExportSlabs, hidesSlabCustomers, withoutSlabCustomerParams } from "@/lib/inventory/access";
import { buildInventoryWhere, approvedOnlyWhere, isMissingSlabMarkError } from "@/lib/inventory/searchWhere";
import { currentUser } from "@/lib/rbac";
import { sqftFromIn, sqmFromIn } from "@/lib/commercial/measure";
import { slabLabel } from "@/lib/slabLabel";
import { displayBatch } from "@/lib/batchDisplay";
import { slabMarkOf, SLAB_MARK_LABEL } from "@/lib/fab/slabMark";
import * as XLSX from "xlsx";
import { CATALOGUE_COLOURS } from "@/lib/catalogue/colours";
import { buildDesignResolver } from "@/lib/inventory/designSuggest";
import { readPrinted } from "@/lib/chromia/printed";
import { notesWithPrint } from "@/lib/chromia/printed-rules";

const db = prisma as any;

export async function GET(request: Request) {
  const g = await inventoryReadGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  if (!mayExportSlabs(await currentUser())) return Response.json({ error: "Not authorized to export" }, { status: 403 });
  try {
    // Sales (PI): the list route's rule — no PI or customer filter, and the two columns empty.
    const hideCustomers = hidesSlabCustomers(g.user);
    const asked = new URL(request.url).searchParams;
    const sp = hideCustomers ? withoutSlabCustomerParams(asked) : asked;
    let where = await buildInventoryWhere(sp);
    // Unapproved stock is ADMIN-only, and only when asked for — the list
    // route's rule, so the export matches the visible view for every caller.
    const showPending = sp.get("pending") === "1" && (await isInventoryAdmin());
    if (!showPending) where = await approvedOnlyWhere(where);
    // No `select`, so every scalar comes back — which from 2026-09-03 includes
    // slabMark, because schema.prisma declares it. THAT IS A DEPLOY-ORDER TRAP:
    // a generated client that knows the field against a database that has not
    // had scripts/0070 asks for a column that is not there and Prisma answers
    // P2022, turning the whole export into "Export failed". `omit` re-runs the
    // identical query without that one column, so the spreadsheet still comes
    // out — with the Mark filled in from the legacy grade, exactly as this file
    // would have printed it yesterday.
    const findRows = { where, orderBy: { slabNumber: "desc" as const }, take: 50000 };
    const rows: any[] = await db.finishedSlab.findMany(findRows).catch((e: any) => {
      if (!isMissingSlabMarkError(e)) throw e;
      return db.finishedSlab.findMany({ ...findRows, omit: { slabMark: true } });
    });
    const aliasRows: any[] = await db.designAlias.findMany({ select: { variant: true, canonical: true } }).catch(() => []);
    // Folded, so the export names a slab the same way both inventory screens do.
    const resolveDesign = buildDesignResolver(
      aliasRows as { variant: string; canonical: string }[],
      [...CATALOGUE_COLOURS.map((c) => c.name), ...aliasRows.map((a) => a.canonical)],
    );
    // MARK BESIDE GRADE, never instead of it. A spreadsheet of stock that shows
    // only the grade cannot answer "which of these have been cut" the moment
    // fabrication stops overwriting the grade with 'CTS' — and a stock list you
    // cannot ask that of is how an already-cut slab gets promised to a customer
    // as a full slab. Two columns, two facts: how good the stone is, and what
    // became of the slab.
    // A slab Chromia printed is its printed design, its stone in a column of its own (lib/chromia/printed-rules;
    // owner, 12 Dec 2026). readPrinted never throws: a failed read leaves every row as its stone.
    const prints = await readPrinted(rows.map((r) => Number(r.slabNumber)));
    const header = ["Slab #","Design","Printed on","Notes","Batch","Thickness","Grade","Mark","Quality Issues","Polish","Bay","Frame","Sqft","Sqm","Age (days)","Status","PI","Customer"];
    const data: (string | number)[][] = [header];
    for (const r of rows) {
      const sqft = sqftFromIn(r.lengthIn ?? 0, r.widthIn ?? 0);
      const age = r.firstSeenAt ? Math.max(0, Math.floor((Date.now() - new Date(r.firstSeenAt).getTime()) / 86400000)) : "";
      data.push([
        r.slabNumber >= 9000000 && r.barcode ? r.barcode : slabLabel(r.slabNumber),
        prints.get(Number(r.slabNumber))?.design ?? (r.design ? resolveDesign(r.design) : ""),
        prints.has(Number(r.slabNumber)) ? (r.design ? resolveDesign(r.design) : "") : "",
        notesWithPrint(prints.get(Number(r.slabNumber)), r.notes),
        displayBatch(r.batchNumber) === "—" ? "" : displayBatch(r.batchNumber),
        r.slabThickness ?? "",
        r.grade ?? "",
        // slabMarkOf falls back to the legacy `grade = 'CTS'` write when the
        // row has no mark — a database without scripts/0070, or a row the
        // backfill has not reached — so the 62 legacy CTS slabs (measured on
        // live Neon 2026-09-03) read "CTS" in this column from the very first
        // export rather than a sheet full of "Full slab" that has already been
        // cut. Words, not codes: this file is opened in Excel by people, and
        // FULL_SLAB is not a thing anybody says out loud.
        SLAB_MARK_LABEL[slabMarkOf(r.slabMark, r.grade)],
        Array.isArray(r.qualityIssue) ? r.qualityIssue.join("; ") : "",
        r.polishType ?? "", r.bayNumber ?? "", r.frameNumber ?? "",
        sqft, sqmFromIn(r.lengthIn ?? 0, r.widthIn ?? 0), age, r.status,
        hideCustomers ? "" : r.reservedForPi ?? "", hideCustomers ? "" : r.customer ?? "",
      ]);
    }
    const ws = XLSX.utils.aoa_to_sheet(data);
    // One width per header, in header order — the extra { wch: 10 } is Mark,
    // sitting right after Grade. A short list here does not throw, it just
    // leaves the tail columns at Excel's default, which is how a mismatch goes
    // unnoticed until someone opens the sheet.
    ws["!cols"] = [{ wch: 10 }, { wch: 24 }, { wch: 20 }, { wch: 22 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 28 }, { wch: 10 }, { wch: 8 }, { wch: 14 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Finished Goods");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="finished-goods-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      },
    });
  } catch (e) {
    console.error("Inventory export error:", e);
    return Response.json({ error: "Export failed" }, { status: 500 });
  }
}
