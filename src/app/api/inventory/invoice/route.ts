// Invoice download — COMMERCIAL and ADMIN only. ?id=<invoice id>
//
// On the read gate because it reads, and still refused to a finished-goods view
// grant by the role check below — which is not an exception to "a viewer sees
// what a full office login sees". Finance and Accounts, who hold this module
// outright, cannot download a dispatch invoice either; it is Commercial's
// paperwork. A viewer is not being shown less than the office, so widening this
// line is its own decision with its own person to ask.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { isCommercialRole } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { inventoryReadGate, isFinishedGoodsAdmin, hidesSlabCustomers } from "@/lib/inventory/access";
import { storedFileResponse } from "@/lib/fileStore/store";

const db = prisma as any;

export async function GET(request: Request) {
  const g = await inventoryReadGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  const role = String((g.user as any)?.role ?? "");
  if (!isFinishedGoodsAdmin(g.user) && !isCommercialRole(role)) return Response.json({ error: "Not available" }, { status: 403 });
  // The dispatch invoice names the customer: not for Sales (PI) (accessRules hidesSlabCustomers).
  if (hidesSlabCustomers(g.user)) return Response.json({ error: "Not available" }, { status: 403 });
  try {
    const id = (new URL(request.url).searchParams.get("id") ?? "").trim();
    if (!id) return Response.json({ error: "id required" }, { status: 400 });
    // data_r2_key beside data: the file is in R2 when the key is set (lib/fileStore).
    // Both are read because the database copy, when the row still has one, is
    // the fallback storedFileResponse serves from.
    const rows: any[] = await db.$queryRaw`SELECT filename, mime, data, data_r2_key FROM fg_dispatch_invoice WHERE id = ${id}`;
    if (!rows.length) return Response.json({ error: "Not found" }, { status: 404 });
    const r = rows[0];
    // Both checks above have passed; only now is the file handed over. From the
    // database (FILE_STORE_MODE unset, or the row has no R2 key): the bytes with
    // exactly the three headers below, as before. In r2 mode with a key: a
    // redirect to a short-lived signed R2 link carrying the same type and an
    // attachment disposition (lib/fileStore/store.ts). A row in neither place
    // answers as a missing row always did.
    const res = await storedFileResponse("fg_dispatch_invoice.data", { key: r.data_r2_key, bytes: r.data }, {
      mime: r.mime,
      filename: r.filename,
      disposition: "attachment",
      bytesHeaders: {
        "Content-Type": r.mime,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `attachment; filename="${String(r.filename).replace(/[^\w.\- ]/g, "_")}"`,
      },
      missing: () => Response.json({ error: "Not found" }, { status: 404 }),
    });
    // A redirect to R2 is never remembered. The store already sends no-store
    // for every sensitive column (rules.ts redirectCacheControl); it is set here
    // too, so this route's promise does not rest on the registry's flag. A kept
    // 302 is keyed on the address, not on who is logged in, and a remembered
    // redirect never reaches the gate or the role checks above: on a
    // shared office PC the next login (an Accounts user, say) would get the
    // invoice from history, and a Commercial role taken away would not bite for
    // half an hour. The old 200 sent no Cache-Control, so every request was
    // asked again; so is every redirect now. The signed link is unchanged, and
    // the bytes from the database (the off mode) go out exactly as the store
    // built them.
    if (res.status >= 300 && res.status < 400) {
      const headers = new Headers(res.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(null, { status: res.status, headers });
    }
    return res;
  } catch (e) {
    console.error("Invoice download error:", e);
    return Response.json({ error: "Failed" }, { status: 500 });
  }
}
