// Finished-goods dashboard KPIs. Gated to inventory roles.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { inventoryReadGate, isInventoryAdmin, SLABS_ONLY_ROLES } from "@/lib/inventory/access";
import { sweepExpiredReservations } from "@/lib/inventory/finishedSlab";
import { buildInventoryWhere, approvedOnlyWhere } from "@/lib/inventory/searchWhere";
import { fgKpiCounts } from "@/lib/inventory/kpiCounts";
import { upkeep } from "@/lib/viewAsServer";

export async function GET(request: Request) {
  const g = await inventoryReadGate();
  if (!g.ok) return Response.json({ error: "Not authorized" }, { status: g.status });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (SLABS_ONLY_ROLES.has(String((g.user as any)?.role ?? ""))) return Response.json({ error: "Not available for this login" }, { status: 403 });
  try {
    // Lapsed PI holds -> AVAILABLE before we count. The one write behind
    // inventoryReadGate, the same one the slabs list makes; the gate's comment
    // in src/lib/inventory/access.ts is the argument for it. Nothing else here
    // writes, and nothing added here may. It runs during a "View as" too, as
    // on the slabs list (upkeep).
    await upkeep(() => sweepExpiredReservations());
    // Cards follow the SAME filters as the slab table (empty filters = global).
    const sp = new URL(request.url).searchParams;
    let w: any = await buildInventoryWhere(sp);
    const showPending = sp.get("pending") === "1" && (await isInventoryAdmin());
    if (!showPending) w = await approvedOnlyWhere(w);
    // The counts themselves: lib/inventory/kpiCounts.ts, shared with the
    // Production Dashboard. Same `w`, same JSON.
    return Response.json(await fgKpiCounts(w));
  } catch (e) {
    console.error("Inventory KPI error:", e);
    return Response.json({ error: "Failed" }, { status: 500 });
  }
}
