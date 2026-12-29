/* eslint-disable @typescript-eslint/no-explicit-any */
// GET /api/photo?id=… — one stored entry photo (the Slab Intake defect photos).
//
// STANDALONE: Pacific ERP's route serves every module's entry photos and
// decides per login and per table who may see which (canSeeModel, station and
// department rules, the finished-goods grant). Here the only photos are Slab
// Intake's, which Slab Intake and Finished Goods show, so the ERP's two rules
// for those — a Slab Intake person, or the Finished Goods audience — are the
// whole rule, and any other login (the Chromia operator) is refused. The response and its headers are
// the ERP's, unchanged.
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/rbac";
import { hasInventoryAccess } from "@/lib/inventory/access";
import { canUseSlabIntake } from "@/lib/inventory/intakeAccess";

const db = prisma as any;

export async function GET(request: Request) {
  try {
    const id = (new URL(request.url).searchParams.get("id") ?? "").trim();
    if (!id) return Response.json({ error: "id required" }, { status: 400 });
    const rows: any[] = await db.$queryRaw`SELECT model, filename, mime, data FROM entry_photo WHERE id = ${id}`;
    if (!rows.length) return Response.json({ error: "Not found" }, { status: 404 });
    const r = rows[0];
    const me = await currentUser();
    const mayLook = canUseSlabIntake(me.role, me.email, process.env.SLAB_INTAKE_EMAILS) || hasInventoryAccess(me);
    if (r.model !== "FinishedSlab" || !mayLook) return Response.json({ error: "Not authorized" }, { status: 403 });
    return new Response(new Uint8Array(r.data), {
      headers: {
        "Content-Type": r.mime,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
        "Content-Disposition": `inline; filename="${String(r.filename).replace(/[^\w.\- ]/g, "_")}"`,
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (e) {
    console.error("Photo error:", e);
    return Response.json({ error: "Failed" }, { status: 500 });
  }
}
