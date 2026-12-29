// Approve / un-approve a design for the Sales register. Inventory roles only
// (Sales itself can't touch it). Body: { design: string, approved: boolean }
/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { inventoryGate, isInventoryAdmin, summaryGate } from "@/lib/inventory/access";
import { sameDesignSpellings } from "@/lib/inventory/approvalKey";

const db = prisma as any;
const schema = z.object({ design: z.string().trim().min(1).max(200), batch: z.string().trim().max(120).optional().default(""), approved: z.boolean() });

// Cheap change detector: version string flips whenever any approval changes.
export async function GET() {
  const g = await summaryGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  try {
    const r: any[] = await db.$queryRaw`
      SELECT (SELECT count(*)::int FROM fg_sales_hidden_design) AS hn,
             (SELECT coalesce(max(at)::text, '') FROM fg_sales_hidden_design) AS ht,
             (SELECT count(*)::int FROM fg_sales_approved_batch) AS an,
             (SELECT coalesce(max(at)::text, '') FROM fg_sales_approved_batch) AS at`;
    const x = r[0] ?? {};
    return Response.json({ v: `${x.hn}|${x.ht}|${x.an}|${x.at}` });
  } catch {
    return Response.json({ v: "" });
  }
}

export async function POST(request: Request) {
  const g = await inventoryGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  if (!(await isInventoryAdmin())) return Response.json({ error: "Only an administrator can approve stock" }, { status: 403 });
  try {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
    const { design, batch, approved } = parsed.data;
    const by = (g.user as any)?.name ?? null;
    // WHAT IS STORED IS WHAT THE GATE LOOKS UP. `design` is the name the
    // register printed — already resolved by /api/inventory/summary — so it is
    // the key as it stands and is stored as posted. It is NOT resolved again:
    // the resolver is not idempotent ("Ultima white" is filed under "Ultima
    // White", which is itself merged into "Brilliant White"), and a second pass
    // would store the tick under a design the line does not belong to.
    //
    // ONE APPROVAL MAY BE STORED UNDER SEVERAL SPELLINGS. The gate and the
    // register compare designs folded (approvalKey.approvalDesignKey), so
    // "Tajmahal" from the slab intake form and "Taj Mahal" from this screen are
    // one approval of one line. An un-tick therefore removes every spelling of
    // the line's design, or the line would stay approved under the spelling
    // nobody posted and the box would tick itself again on the next refresh.
    // A tick adds nothing when some spelling already holds it.
    if (batch === "") {
      // design-level master switch: hidden-list toggle
      const rows: { design: string }[] = await db.$queryRaw`SELECT design FROM fg_sales_hidden_design WHERE batch = ''`;
      const same = sameDesignSpellings(rows.map((r) => r.design), design);
      if (approved) {
        if (same.length) await db.$executeRaw`DELETE FROM fg_sales_hidden_design WHERE batch = '' AND design = ANY(${same}::text[])`;
      } else if (!same.length) {
        await db.$executeRaw`INSERT INTO fg_sales_hidden_design (design, batch, hidden_by) VALUES (${design}, '', ${by}) ON CONFLICT (design, batch) DO NOTHING`;
      }
    } else {
      const rows: { design: string }[] = await db.$queryRaw`SELECT design FROM fg_sales_approved_batch WHERE batch = ${batch}`;
      const same = sameDesignSpellings(rows.map((r) => r.design), design);
      if (approved) {
        // batch approved -> enters the register + Sales view
        if (!same.length) await db.$executeRaw`INSERT INTO fg_sales_approved_batch (design, batch, approved_by) VALUES (${design}, ${batch}, ${by}) ON CONFLICT (design, batch) DO NOTHING`;
      } else if (same.length) {
        // batch unticked -> back to PENDING (out of the register + Sales view)
        await db.$executeRaw`DELETE FROM fg_sales_approved_batch WHERE batch = ${batch} AND design = ANY(${same}::text[])`;
      }
    }
    return Response.json({ ok: true });
  } catch (e) {
    console.error("Sales approve error:", e);
    return Response.json({ error: "Failed" }, { status: 500 });
  }
}
