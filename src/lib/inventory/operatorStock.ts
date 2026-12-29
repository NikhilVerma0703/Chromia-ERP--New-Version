// What the Chromia operator's Finished Goods reads, and the one thing it writes.
// operatorRules.ts says who that is and what may be asked.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { CATALOGUE_COLOURS } from "@/lib/catalogue/colours";
import { readPrinted } from "@/lib/chromia/printed";
import { sqftFromIn } from "@/lib/commercial/measure";
import { buildDesignResolver } from "@/lib/inventory/designSuggest";
import { assignSlabLocation, type LocationAssignResult } from "@/lib/inventory/finishedSlab";
import { pageSplit, parseOffset } from "@/lib/inventory/listPage";
import { isFinishedGoodsOperator, operatorSearch, type BayChange } from "@/lib/inventory/operatorRules";
import { andWhere, approvedOnlyWhere, buildInventoryWhere, designNameKey } from "@/lib/inventory/searchWhere";
import { NB_FLOOR } from "@/lib/inventory/slabOrder";
import { sourceFilterWhere } from "@/lib/inventory/slabSource";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/rbac";

const db = prisma as any;

/** 401 nobody is signed in · 403 any login but the Chromia operator · 200. */
export async function operatorStockGate(): Promise<{ status: 200 | 401 | 403; user: any }> {
  const user = await currentUser();
  return { status: !user ? 401 : isFinishedGoodsOperator(user) ? 200 : 403, user };
}

/** One row of the table: its columns and nothing else of the slab. No customer,
 *  PI, note or source is ever sent to this login. */
export interface OperatorSlab {
  slabNumber: number;
  barcode: string | null;
  design: string | null;
  /** Set when Chromia printed the slab: `design` is then the printed design, this the stone under it. */
  baseDesign?: string | null;
  chromiaName?: string | null;
  batchNumber: string | null;
  slabThickness: string | null;
  grade: string | null;
  slabMark: string | null;
  qualityIssue: string[];
  polishType: string | null;
  bayNumber: string | null;
  frameNumber: string | null;
  sqft: number;
  ageDays: number | null;
  status: string;
}

const COLUMNS = {
  slabNumber: true, barcode: true, design: true, batchNumber: true, slabThickness: true, grade: true, slabMark: true,
  qualityIssue: true, polishType: true, bayNumber: true, frameNumber: true, status: true,
  // Read for a column, never sent: the size and the age are worked out from them, and whether a hold has lapsed.
  lengthIn: true, widthIn: true, firstSeenAt: true, reservationExpiresAt: true,
};

/** Rows in one answer: all of this stock today (about 4,000), and the page asks for the rest when there is more. */
export const OPERATOR_PAGE = 5000;

/**
 * The stock this login works on: what the Source filter of Finished Goods lists
 * as entered or corrected by hand (owner: nothing from QC or the bulk upload),
 * and only what Sales has approved, as every login but an admin sees it. The
 * clause is that filter's own, so the two lists are one, and every read and every
 * change below adds it: no request can take it off. With no clause, or no answer
 * about approval, it fails instead of showing more.
 */
async function ownStock(): Promise<any> {
  const byHand = sourceFilterWhere("MANUAL_ENTRY");
  if (!byHand) throw new Error("no filter for the operator's stock");
  return approvedOnlyWhere(byHand, { strict: true });
}

export interface OperatorList {
  total: number;
  slabs: OperatorSlab[];
  /** The names the Colour box offers for these slabs: those a search answers by. */
  designs: string[];
}

/** The slabs that match, in the order and under the names /api/inventory gives them. */
export async function listOperatorSlabs(asked: URLSearchParams): Promise<OperatorList> {
  const own = await ownStock();
  const where = andWhere(await buildInventoryWhere(operatorSearch(asked), own), own);
  const numbered = { AND: [where, { slabNumber: { lt: NB_FLOOR } }] };
  const nb = { AND: [where, { slabNumber: { gte: NB_FLOOR } }] };
  const [numberedCount, nbCount, aliases] = await Promise.all([
    db.finishedSlab.count({ where: numbered }),
    db.finishedSlab.count({ where: nb }),
    db.designAlias.findMany({ select: { variant: true, canonical: true } }).catch(() => []) as Promise<{ variant: string; canonical: string }[]>,
  ]);
  const page = pageSplit(parseOffset(asked.get("offset")), OPERATOR_PAGE, numberedCount);
  const rows: any[] = (await Promise.all([
    page.real ? db.finishedSlab.findMany({ where: numbered, orderBy: { slabNumber: "desc" }, ...page.real, select: COLUMNS }) : [],
    page.nb ? db.finishedSlab.findMany({ where: nb, orderBy: { slabNumber: "asc" }, ...page.nb, select: COLUMNS }) : [],
  ])).flat();
  const nameOf = buildDesignResolver(aliases, [...CATALOGUE_COLOURS.map((c) => c.name), ...aliases.map((a) => a.canonical)]);
  const prints = await readPrinted(rows.map((r) => Number(r.slabNumber)));
  // The Colour box offers what the main section's offers (api/inventory/filters): a printed slab's print, or the name
  // its stone was merged into. The table can show a stone in the colour chart's spelling, which a search may not find.
  const merged = new Map(aliases.map((a) => [designNameKey(a.variant), a.canonical]));
  const designs = new Map<string, string>();
  for (const r of rows) {
    const name: string = prints.get(Number(r.slabNumber))?.design ?? merged.get(designNameKey(r.design)) ?? r.design ?? "";
    const key = designNameKey(name);
    if (key && !designs.has(key)) designs.set(key, name);
  }
  const now = Date.now();
  const slabs = rows.map((r): OperatorSlab => {
    const print = prints.get(Number(r.slabNumber));
    const stone: string | null = r.design ? nameOf(r.design) : null;
    return {
      slabNumber: r.slabNumber,
      barcode: r.barcode,
      design: print ? print.design : stone,
      ...(print ? { baseDesign: stone, chromiaName: print.chromiaName } : {}),
      batchNumber: r.batchNumber,
      slabThickness: r.slabThickness,
      grade: r.grade,
      slabMark: r.slabMark,
      qualityIssue: r.qualityIssue ?? [],
      polishType: r.polishType,
      bayNumber: r.bayNumber,
      frameNumber: r.frameNumber,
      sqft: sqftFromIn(r.lengthIn ?? 0, r.widthIn ?? 0),
      ageDays: r.firstSeenAt ? Math.max(0, Math.floor((now - new Date(r.firstSeenAt).getTime()) / 86_400_000)) : null,
      // A hold past its date reads as available, as Finished Goods shows it. That screen also releases the hold when
      // it loads (sweepExpiredReservations); nothing this login does writes anything but a bay, so here it is only read.
      status: r.status === "RESERVED" && r.reservationExpiresAt && new Date(r.reservationExpiresAt).getTime() < now ? "AVAILABLE" : r.status,
    };
  });
  return { total: numberedCount + nbCount, slabs, designs: [...designs.values()] };
}

/**
 * Put one slab in a bay, or take its bay off (null). It is the slab's one record
 * and its one history, through the function "Move to bay" uses, so every screen
 * of the ERP reads it at once. Null when the slab is not in this login's stock.
 */
export async function setOperatorBay(change: BayChange, by: string | null): Promise<LocationAssignResult | null> {
  const own = await ownStock();
  const here: number = await db.finishedSlab.count({ where: { AND: [own, { slabNumber: change.slab }] } });
  return here === 1 ? assignSlabLocation([change.slab], { bay: change.bay, by }) : null;
}
