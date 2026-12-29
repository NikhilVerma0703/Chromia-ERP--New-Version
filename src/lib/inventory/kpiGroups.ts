// THE FINISHED-GOODS KPI FIGURES FROM ONE GROUPED READ. Pure: no database, no
// alias imports, so `node --test` runs it (tests/inventoryKpiGroups.test.ts).
//
// The KPI strip used to be six separate reads of fg_finished_slab over the same
// `where` — a total, three GROUP BYs (grade, status, thickness) and two counts
// (repolish, rework) — each its own full pass over the table and its own round
// trip to Neon. They are all sums over one GROUP BY of the five columns they
// read, so lib/inventory/kpiCounts.ts now reads that once and these functions
// cut it the six ways the old queries did. What each old query asked, and the
// rows of the grouped read that answer it:
//
//   total         count where w                          every row
//   byStatus      group by status where w                every row, by status
//   byGrade       group by grade where onFloor           onFloor rows, by grade
//   byThickness   group by thickness where onFloor       onFloor rows, by thickness
//   pendingPolish count where {...w, repolishStatus: RR} rows whose repolishStatus is RR
//   pendingRw     count where {...w, rwStatus: RW}       rows whose rwStatus is RW
//
// onFloor is {...w, status: w.status ?? {not: "DISPATCHED"}}: with a status
// filter in `w` it IS `w` (every row); without one it is the rows not
// DISPATCHED (status is a required enum, so there is no NULL to lose).
//
// The two counts SET their column over whatever `w` said about it. Read off
// rows already narrowed by `w`, that is the same answer only while `w` says
// nothing about the column or says the same value — polishFromGroups /
// rwFromGroups answer exactly that, and kpiCounts runs the old count otherwise.
// (No filter on the slab list sets repolishStatus today; ?rw=1 sets rwStatus
// to the very value counted.)
//
// The grade × thickness matrix the Production Dashboard's finished-goods card
// draws is the same onFloor rows, so it comes from this read too.

export const KPI_GROUP_BY = ["status", "grade", "slabThickness", "repolishStatus", "rwStatus"] as const;
export const REPOLISH_REQUIRED = "Repolish Required";
export const RW_ONGOING = "RW Required and ongoing";

export interface KpiGroupRow {
  status: string;
  grade: string | null;
  slabThickness: string | null;
  repolishStatus: string | null;
  rwStatus: string | null;
  _count: { _all: number };
}

type Counted<K extends string> = Array<{ [P in K]: string | null } & { _count: { _all: number } }>;

/** Whether pendingPolish can be read off rows narrowed by `w`. */
export function polishFromGroups(w: { repolishStatus?: unknown }): boolean {
  return w.repolishStatus === undefined || w.repolishStatus === REPOLISH_REQUIRED;
}
/** Whether pendingRw can be read off rows narrowed by `w`. */
export function rwFromGroups(w: { rwStatus?: unknown }): boolean {
  return w.rwStatus === undefined || w.rwStatus === RW_ONGOING;
}

function countBy<K extends "status" | "grade" | "slabThickness">(rows: readonly KpiGroupRow[], key: K): Counted<K> {
  const m = new Map<string | null, number>();
  for (const r of rows) m.set(r[key], (m.get(r[key]) ?? 0) + r._count._all);
  return [...m].map(([v, n]) => ({ [key]: v, _count: { _all: n } }) as { [P in K]: string | null } & { _count: { _all: number } });
}

/**
 * The six figures (and the dashboard's matrix) from the grouped rows.
 * `statusFiltered`: `w.status != null` — onFloor's own `??` test.
 */
export function kpiFromGroups(rows: readonly KpiGroupRow[], statusFiltered: boolean) {
  // Off the floor: DISPATCHED, and NOT_FOUND (an approved Read Inventory did not find it; 14 Dec 2026).
  const floor = statusFiltered ? rows : rows.filter((r) => r.status !== "DISPATCHED" && r.status !== "NOT_FOUND");
  const sum = (rs: readonly KpiGroupRow[]) => rs.reduce((n, r) => n + r._count._all, 0);
  const matrix = new Map<string, { grade: string | null; slabThickness: string | null; _count: { _all: number } }>();
  for (const r of floor) {
    const k = JSON.stringify([r.grade, r.slabThickness]);
    const was = matrix.get(k);
    if (was) was._count._all += r._count._all;
    else matrix.set(k, { grade: r.grade, slabThickness: r.slabThickness, _count: { _all: r._count._all } });
  }
  return {
    total: sum(rows),
    byStatus: countBy(rows, "status"),
    byGrade: countBy(floor, "grade"),
    byThickness: countBy(floor, "slabThickness"),
    pendingPolish: sum(rows.filter((r) => r.repolishStatus === REPOLISH_REQUIRED)),
    pendingRw: sum(rows.filter((r) => r.rwStatus === RW_ONGOING)),
    /** onFloor rows grouped by grade and stored thickness — the Production
     *  Dashboard's finished-goods matrix, which read it as its own GROUP BY. */
    matrix: [...matrix.values()],
  };
}
