import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { canAccessInventory, canWriteInventory, isInventoryAdmin, mayExportSlabs, mayPickBay, SUMMARY_ONLY_ROLES, SLABS_ONLY_ROLES } from "@/lib/inventory/access";
import { currentRole, currentUser } from "@/lib/rbac";
import { InventoryDashboard } from "@/components/inventory/InventoryDashboard";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  if (!(await canAccessInventory())) redirect("/");
  // The module's own admin: a real admin, and the Chromia Incharge (owner, 29 Dec
  // 2026: "the same Finished Good experience that the Main ERP Admin currently
  // has"). The routes ask the same function, so the screen draws what they allow.
  const admin = await isInventoryAdmin();
  // "Open QC record" leads to the production tables, which are not part of this
  // module and which only a real admin of the logins that see the link can open.
  // STANDALONE: off for everyone. The link opens the QC row in the main ERP's
  // production tables (/tables/PolishQc), which are not in this app.
  const qcRecords = false;
  const role = await currentRole();
  const summaryOnly = SUMMARY_ONLY_ROLES.has(role);
  const slabsOnly = SLABS_ONLY_ROLES.has(role);
  // MAY LOOK, MAY NOT TOUCH — the 2026-09-14 view grant (users.fg_view), which
  // chromia@ and gibin@ hold. Asked as `!canWriteInventory(user)` rather than as
  // `hasFgView(user)` on purpose: canWriteInventory IS the rule inventoryGate()
  // runs on every write route, so the controls this hides are exactly the ones
  // the server would refuse, and the two cannot drift apart. It also keeps the
  // grant additive in the way scripts/0083-fg-view-grant.sql insists on — an
  // ACCOUNTS login handed the flag as well still writes, because it still
  // passes the write rule and so is not read-only here.
  //
  // It is true for a SALES login too (Sales writes nothing in this module and
  // never did), which is correct and today invisible: the summary screen that
  // role gets has no control that posts.
  const readOnly = !canWriteInventory(await currentUser());
  // Who gets "Download (Excel)" on the Slabs tab — the rule the export route
  // asks again. Admin, Commercial and, from 13 Oct 2026, the view grant (gibin@).
  const mayExport = mayExportSlabs(await currentUser());
  return (
    <Shell>
      {/* Full width, as every page of Chromia (owner, 29 Dec 2026). globals.css gives it to a page that holds
          .chromia-root; this one is empty, so that nothing of the dashboard itself changes. */}
      <div className="chromia-root" hidden />
      <InventoryDashboard admin={admin} summaryOnly={summaryOnly} slabsOnly={slabsOnly} readOnly={readOnly} mayExport={mayExport} qcRecords={qcRecords} pickBay={mayPickBay(await currentUser())} />
    </Shell>
  );
}
