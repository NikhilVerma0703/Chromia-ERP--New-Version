// The finished-goods KPI counts — moved verbatim out of /api/inventory/kpi so
// the Production Dashboard reads the SAME counts server-side (an RSC must not
// fetch its own API, and MAINTENANCE's cap would 403 a client fetch).
//
// WHAT STAYS IN THE ROUTE: its gate (inventoryReadGate), the SLABS_ONLY
// refusal, sweepExpiredReservations() (the one write, deliberately NOT made
// by the dashboard — it shows the lapsed holds as a count instead), the
// filters from the slab table and the pending-approval rule. The route then
// hands its `where` to fgKpiCounts() and returns what it returns, byte for
// byte the JSON it returned before.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { prisma } from "@/lib/prisma";
import { andWhere, anyCutWhere, slabMarkAvailable, isMissingSlabMarkError } from "@/lib/inventory/searchWhere";
import { canonThickness } from "@/lib/thickness";
import { KPI_GROUP_BY, REPOLISH_REQUIRED, RW_ONGOING, kpiFromGroups, polishFromGroups, rwFromGroups, type KpiGroupRow } from "@/lib/inventory/kpiGroups";

const db = prisma as any;

/** The KPI JSON for slabs matching `w` (already narrowed to approved stock by
 *  the caller unless an admin asked for pending). Throws on a failed read. */
export async function fgKpiCounts(w: any) {
  return (await fgKpiGroups(w)).counts;
}

/** fgKpiCounts' JSON (`counts`), and the on-hand grade × thickness rows the
 *  same read already holds (`matrix`, the Production Dashboard's card). */
export async function fgKpiGroups(w: any) {
  // "Stock on hand", the same shape the grade and thickness cards already use.
  // NOT_FOUND is off the floor too (an approved Read Inventory did not find it; 14 Dec 2026).
  const onFloor: any = { ...w, status: w.status ?? { notIn: ["DISPATCHED", "NOT_FOUND"] } };
  // HOW MANY OF THESE SLABS HAVE BEEN CUT — grade OR mark (searchWhere
  // anyCutWhere). It cannot be `byGrade` + `byMark` added together: a slab
  // can carry both signals, so a sum would double-count it. One counted query
  // with an OR is the only shape that cannot.
  //
  // AND THE FALLBACK IS GONE. This used to catch a missing slab_mark and
  // re-count on the grade alone, with a comment saying that "keeps the card
  // reading today's 60 rather than 500ing the whole KPI strip". THAT COMMENT
  // WAS TRUE FOR ONE DAY. scripts/0071 and 0072 then regraded all 63 cut
  // slabs from 'CTS' to 'B', and the grade count now reads 0 — measured on
  // live Neon 2026-09-03: zero rows with grade 'CTS'/'SAMPLE' anywhere, 61
  // cut slabs on the floor, all grade 'B' and mark 'CTS'. So the fallback
  // stopped being a smaller true number and became a false one, printed in
  // the same confident type as the real thing.
  //
  // `null` INSTEAD, and the card renders "?". A KPI strip that cannot say how
  // much stock has been cut must say that, not say "none": nobody quotes
  // against a question mark, and everybody quotes against a zero. The rest of
  // the strip (statuses, grades, thicknesses) does not depend on the mark and
  // still answers, so one unreadable column does not take the whole header
  // down either.
  const hasMark = await slabMarkAvailable();
  const cutCount: Promise<number | null> = hasMark
    ? db.finishedSlab
        .count({ where: andWhere(onFloor, anyCutWhere(true)) })
        // The column can be dropped from under a stale client between the
        // probe and this query. Same answer as above: unknown, not zero.
        .catch((e: any) => {
          if (!isMissingSlabMarkError(e)) throw e;
          return null;
        })
    : Promise.resolve(null);
  // ONE GROUPED READ for the total, the status, grade and thickness splits and
  // the repolish and rework counts — six reads of the table until 2026-10-01,
  // each a full pass and a round trip. lib/inventory/kpiGroups.ts cuts the
  // rows the six ways those queries did (grades and thicknesses = stock on
  // hand, onFloor above) and says when a count must still be read on its own.
  const [groups, polishOwn, rwOwn, cut] = await Promise.all([
    db.finishedSlab.groupBy({ by: [...KPI_GROUP_BY], _count: { _all: true }, where: w }) as Promise<KpiGroupRow[]>,
    polishFromGroups(w) ? null : db.finishedSlab.count({ where: { ...w, repolishStatus: REPOLISH_REQUIRED } }),
    rwFromGroups(w) ? null : db.finishedSlab.count({ where: { ...w, rwStatus: RW_ONGOING } }),
    cutCount,
  ]);
  const grouped = kpiFromGroups(groups, w.status != null);
  const { total, byGrade, byStatus, byThickness } = grouped;
  const pendingPolish: number = polishOwn ?? grouped.pendingPolish;
  const pendingRw: number = rwOwn ?? grouped.pendingRw;
  const g_ = (grade: string) => byGrade.find((r: any) => r.grade === grade)?._count?._all ?? 0;
  const s_ = (status: string) => byStatus.find((r: any) => r.status === status)?._count?._all ?? 0;
  // Summed over every stored spelling of the thickness, not one exact string:
  // the column is free text ("1.2 cm", "12mm", "12 mm" are one thickness), and
  // the card's click-through (searchWhere) matches the same set, so the number
  // and the list behind it agree.
  const t_ = (thk: string) => byThickness
    .filter((r: any) => canonThickness(r.slabThickness) === thk)
    .reduce((n: number, r: any) => n + (r._count?._all ?? 0), 0);
  const counts = {
    total,
    gradeA: g_("A"), gradeA2: g_("A2"), gradeB: g_("B"), gradeC: g_("C"),
    // THREE THINGS NOW SHARE THE WORD CTS, so each is named for what it
    // actually counts and none of them is left to be guessed at:
    //
    //   cut        slabs that HAVE BEEN CUT — grade says CTS/SAMPLE, or the
    //              mark does. The honest name for the concept, and the one to
    //              read from here on. 61 on the floor today, ALL of them found
    //              by the mark: since scripts/0071 and 0072 no slab anywhere
    //              carries a cut GRADE, so the grade arm of the OR contributes
    //              nothing and the mark is carrying this number alone.
    //              `null` when the mark could not be read — see above; it is
    //              "we cannot tell", and the dashboard prints "?" for it. It
    //              is NEVER 0 to mean unknown, because 0 is also a real and
    //              very different answer.
    //   cts        the SAME NUMBER (or the same null), under the older key the
    //              dashboard's CTS card already reads. Kept so nothing on the
    //              screen goes blank on deploy, and widened from `g_("CTS")`
    //              for the reason this whole change exists: a grade-only count
    //              now reads zero while the yard holds 61 cut slabs.
    //
    //              NOTE FOR WHOEVER READS THIS CARD ON THE DASHBOARD: it
    //              OVERLAPS gradeA/A2/B/C. All 61 are grade 'B' and are
    //              counted there too, so this number must never be added into
    //              the grade cards — see InventoryDashboard, which for that
    //              reason no longer renders it inside the "Grades" block.
    //   ctsStatus  the inventory STATUS somebody applied by hand (below). A
    //              different fact about a different column: a slab can carry
    //              the status without having been cut, and — far more often —
    //              be cut without anyone having applied the status. That gap
    //              is why the dispatch rule reads the mark, not the status.
    cut, cts: cut, printing: g_("Printing"),
    thk12mm: t_("12 mm"), thk2cm: t_("2 cm"), thk3cm: t_("3 cm"),
    available: s_("AVAILABLE"), reserved: s_("RESERVED"), packed: s_("PACKED"), dispatched: s_("DISPATCHED"), returned: s_("RETURNED"),
    // ctsStatus, not `cts`: this endpoint already returns `cts`/`cut` for the
    // slabs that HAVE BEEN CUT (a few lines up — the grade said so, or the
    // mark does). Two different things share the name in the domain; they
    // must not share it in the payload.
    ctsStatus: s_("CTS"),
    // Slabs the Chromia register has taken for printing (scripts/0063) —
    // written only by the Chromia intake bridge, never by hand.
    chromia: s_("CHROMIA"),
    // Slabs an approved Read Inventory (the RFID stock count, lib/rfidCount) did not find — off the floor, kept.
    notFound: s_("NOT_FOUND"),
    pendingPolish, pendingRw,
  };
  return { counts, matrix: grouped.matrix };
}
