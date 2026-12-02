/**
 * Recalibration board — what the Recalibration page counts and lists
 * (27 Oct 2026). Pure: the repository hands in each slab's saved trips and
 * QC outcome, and everything here is arithmetic on them, so the KPIs, the
 * card a user clicks and the rows under it cannot disagree.
 *
 * WHICH SLABS: those QC sent to recalibration — Grade C → Recalibration at
 * Slab Entry (or again after a pass) — with every trip they have made.
 *
 * NINE KPIs IN TWO SECTIONS — the owner's FINAL definitions (2 Dec 2026,
 * change 5, which replace those of 19 Nov, 21 Nov and 1 Dec):
 *
 *   OVERALL STATUS — history.
 *     Total Recalibrated Slabs   every SLAB ever graded C → Recalibration —
 *                                ONCE, however many attempts it made, and
 *                                whatever became of it (cleared, dispatched,
 *                                trimmed, rejected). A slab whose C →
 *                                Recalibration was corrected away on Slab
 *                                Records Edit before its trip came back has
 *                                no trip left (the correction removes it), so
 *                                it is not counted;
 *     Total Sent                 every SEND — a Sent Date on any attempt —
 *                                TRANSACTIONS: a slab sent 5 times is 5;
 *     Total Received             every RECEIPT, the same way;
 *     Total Pending              Sent − Received (transactions).
 *   A date cleared on Edit (change 4) stops counting at once: these read the
 *   saved trips, nothing else.
 *
 *   CURRENT STATUS — where each slab is NOW, each slab in at most one of the
 *   first four cards (currentPositionOf), Available a part of Received:
 *     Ready for Recalibration    graded C → Recalibration and waiting to be
 *                                sent, ANY attempt — "Ready for
 *                                Recalibration", "Need 2nd Time
 *                                Recalibration" … (a slab condemned again
 *                                after its QC comes back here);
 *     Sent for Recalibration     out at recalibration, any attempt, until its
 *                                receipt is saved;
 *     Received from Recalibration back from any attempt and its QC not done
 *                                yet: received and not reprinted, OR reprinted
 *                                and its QC awaiting (awaitingQcAfterReprint).
 *                                The QC Report takes it out — to Stock, Sample
 *                                Cutting, Trimming, Ready (C → Recalibration
 *                                again); SENT TO (Trimming / Reject) too;
 *     Available after Recal.     received and NOT reprinted yet — Received
 *                                minus the received slabs already reprinted
 *                                (availableTrip): reprinting takes a slab out
 *                                of Available but leaves it in Received until
 *                                its QC;
 *     Rejected Slabs             rejected from Received (SENT TO → Reject,
 *                                Crack / Bend / Others), not reprinted since.
 *
 * Every card is a view of the table: the Overall cards list one row per event
 * (with its attempt number and dates), the Current cards one row per slab.
 * The count on a card is its rows, always — the same function makes both.
 * With no card chosen, each slab is one row, on its latest trip.
 */
import { parseSlabSearch } from '@/lib/chromia/kpi-slab-search';
import { attemptsUsed, openTrip, stageOf, type Trip } from '@/lib/chromia/recalibration-flow';
import { isPlantDayKey, plantDayRange } from '@/lib/chromia/plant-time';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';

/** OVERALL STATUS — events, from the beginning. */
export const OVERALL_VIEWS = ['recalibrated', 'sent', 'received', 'pending'] as const;
/** CURRENT STATUS — slabs, where they are now; Rejected Slabs fifth (1 Dec 2026). */
export const CURRENT_VIEWS = ['ready', 'out', 'returned', 'available', 'rejected'] as const;
export const BOARD_VIEWS = [...OVERALL_VIEWS, ...CURRENT_VIEWS] as const;
export type OverallView = (typeof OVERALL_VIEWS)[number];
export type CurrentView = (typeof CURRENT_VIEWS)[number];
export type BoardView = (typeof BOARD_VIEWS)[number];

export const BOARD_VIEW_LABELS: Record<BoardView, string> = {
  recalibrated: 'Total Recalibrated Slabs',
  sent: 'Total Slabs Sent for Recalibration',
  received: 'Total Slabs Received from Recalibration',
  pending: 'Total Pending Slabs from Recalibration',
  ready: 'Ready for Recalibration',
  out: 'Sent for Recalibration',
  returned: 'Received from Recalibration',
  available: 'Available Slabs after Recalibration',
  rejected: 'Rejected Slabs',
};

export interface BoardSlab {
  id: string;
  /** The slab's number — what Search by Slab Number reads (30 Nov 2026). */
  slabNo?: string;
  disposition: string | null;
  writtenOff: boolean;
  trips: readonly Trip[];
}

export type BoardKpis = Record<BoardView, number>;

/** One table row: a slab, and the trip the row is about (null: none yet). */
export interface BoardRow {
  slabId: string;
  attemptNumber: number | null;
}

const byAttemptDesc = (a: Trip, b: Trip) => b.attemptNumber - a.attemptNumber;

/**
 * Reprinted after its latest receipt and its QC not done yet (2 Dec 2026,
 * change 5): back on the line on its new pass, no grade yet. It stays in
 * Received from Recalibration — its QC is completed from there — but has left
 * Available.
 */
export function awaitingQcAfterReprint(slab: BoardSlab): boolean {
  const receipt = latestReceipt(slab);
  // Not a receipt SENT TO closed (Reject / Trimming): that slab left Recalibration — its reprint is new production.
  return stageOf(slab) === 'IN_PRODUCTION' && Boolean(receipt?.restartedAt) && !receipt?.sentTo && receipt === latestTripOf(slab);
}

/**
 * Where a slab is NOW, as one Current Status card — or null for none
 * (cleared, written off, in Trimming, or on the line with no recalibration
 * behind it). Each slab is in at most one card, so Ready, Sent, Received and
 * Rejected never count a slab twice between them (2 Dec 2026, change 5).
 */
export function currentPositionOf(slab: BoardSlab): CurrentView | null {
  const stage = stageOf(slab);
  switch (stage) {
    case 'AWAITING_SEND':
      // Any attempt (change 5): "Ready for Recalibration", "Need 2nd Time Recalibration" …
      return 'ready';
    case 'OUT':
      return 'out';
    case 'RETURNED':
      return 'returned';
    case 'REJECTED':
      return 'rejected';
    case 'IN_PRODUCTION':
      // Reprinted, QC awaiting: still Received until its QC (change 5).
      return awaitingQcAfterReprint(slab) ? 'returned' : null;
    default:
      return null;
  }
}

/**
 * Where SENT TO may take a slab from (1 Dec 2026): Ready, or Received while it
 * is still back and NOT reprinted — once reprinted, its QC decides where it
 * goes, not SENT TO.
 */
export function sentToPositionOf(slab: BoardSlab): 'ready' | 'returned' | null {
  const stage = stageOf(slab);
  return stage === 'AWAITING_SEND' ? 'ready' : stage === 'RETURNED' ? 'returned' : null;
}

/** The slab's latest trip, by attempt. */
function latestTripOf(slab: BoardSlab): Trip | undefined {
  return [...slab.trips].sort(byAttemptDesc)[0];
}

/** The slab's latest receipt — the trip its Received row shows. */
function latestReceipt(slab: BoardSlab): Trip | undefined {
  return [...slab.trips].sort(byAttemptDesc).find((trip) => trip.sentDate && trip.receivedDate);
}

/**
 * Available Slabs after Recalibration (21 Nov 2026): a trip that came back —
 * Received Date saved — and was not reprinted after it (no restart), on a
 * slab that is not written off. Any attempt, 1st to 5th. A receipt the slab
 * left on through SENT TO — to Trimming, or rejected (1 Dec 2026) — is not.
 */
export function availableTrip(slab: BoardSlab, trip: Trip): boolean {
  return Boolean(trip.sentDate && trip.receivedDate && !trip.restartedAt && !trip.sentTo && !slab.writtenOff);
}

/** Does this trip belong in an OVERALL transaction view (Sent, Received, Pending)? */
function inOverallView(trip: Trip, view: Exclude<OverallView, 'recalibrated'>): boolean {
  const sent = Boolean(trip.sentDate);
  const back = sent && Boolean(trip.receivedDate);
  switch (view) {
    case 'sent':
      return sent;
    case 'received':
      return back;
    case 'pending':
      return sent && !back;
  }
}

const isOverall = (view: BoardView): view is OverallView => (OVERALL_VIEWS as readonly string[]).includes(view);

/** A Current Status card — the four whose list has Search by Slab Number (30 Nov 2026). */
export const isCurrentView = (view: BoardView | null): view is CurrentView =>
  view !== null && (CURRENT_VIEWS as readonly string[]).includes(view);

/** Total Recalibrated Slabs (change 5): a slab with any recalibration record, once. */
export function recalibratedSlab(slab: BoardSlab): boolean {
  return slab.trips.length > 0;
}

const TRANSACTION_VIEWS = ['sent', 'received', 'pending'] as const;

/** The nine KPIs — each the number of rows its card shows (boardRows). */
export function boardKpis(slabs: readonly BoardSlab[]): BoardKpis {
  const kpis = Object.fromEntries(BOARD_VIEWS.map((v) => [v, 0])) as BoardKpis;
  for (const slab of slabs) {
    // History: the slab once; its sends and receipts each (transactions).
    if (recalibratedSlab(slab)) kpis.recalibrated += 1;
    for (const trip of slab.trips) for (const view of TRANSACTION_VIEWS) if (inOverallView(trip, view)) kpis[view] += 1;
    // Now: one card each — and Available, part of Received.
    const position = currentPositionOf(slab);
    if (position) kpis[position] += 1;
    // Each slab once: only its latest receipt can still be waiting (no double count across attempts).
    const receipt = latestReceipt(slab);
    if (receipt && availableTrip(slab, receipt)) kpis.available += 1;
  }
  return kpis;
}

/** The trip a slab's own row shows: the open one, else the latest. */
function rowTrip(slab: BoardSlab): Trip | undefined {
  return openTrip(slab.trips) ?? [...slab.trips].sort(byAttemptDesc)[0];
}

/**
 * The rows for a view, in the order the list is read: a slab per row (no
 * view, or a Current Status card), or an event per row (an Overall Status
 * card), newest attempt of each slab first. Rows of one slab stay together.
 */
export function boardRows(slabs: readonly BoardSlab[], view: BoardView | null): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const slab of slabs) {
    if (view === null) {
      rows.push({ slabId: slab.id, attemptNumber: rowTrip(slab)?.attemptNumber ?? null });
    } else if (view === 'recalibrated') {
      // One row per slab, on its latest trip (change 5).
      if (recalibratedSlab(slab)) rows.push({ slabId: slab.id, attemptNumber: rowTrip(slab)?.attemptNumber ?? null });
    } else if (isOverall(view)) {
      for (const trip of [...slab.trips].sort(byAttemptDesc)) {
        if (inOverallView(trip, view)) rows.push({ slabId: slab.id, attemptNumber: trip.attemptNumber });
      }
    } else if (view === 'available') {
      // The slab's latest receipt, still waiting for reprinting.
      const receipt = latestReceipt(slab);
      if (receipt && availableTrip(slab, receipt)) rows.push({ slabId: slab.id, attemptNumber: receipt.attemptNumber });
    } else if (view === 'returned') {
      // Back, QC not done — on its latest receipt (change 5).
      if (currentPositionOf(slab) === 'returned') rows.push({ slabId: slab.id, attemptNumber: latestReceipt(slab)?.attemptNumber ?? null });
    } else if (currentPositionOf(slab) === view) {
      rows.push({ slabId: slab.id, attemptNumber: rowTrip(slab)?.attemptNumber ?? attemptsUsed(slab.trips) + 1 });
    }
  }
  return rows;
}

// ─────────────────────────────────────────────────────────── Find a Slab ───

export interface BoardFilters {
  productionDate: string;
  batchNo: string;
  slabNo: string;
  baseMaterial: string;
  fileName: string;
  view: BoardView | null;
  /**
   * Search by Slab Number in the chosen Current Status card's list (30 Nov
   * 2026, lib/chromia/kpi-slab-search.ts) — empty unless a Current card is
   * chosen. Not a Find a Slab field: it narrows that card's rows only.
   */
  slabSearch: string;
}

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return (value ?? '').trim();
}

export function parseBoardFilters(params: RawSearchParams): BoardFilters {
  const productionDate = first(params.productionDate);
  const named = first(params.view);
  const view = (BOARD_VIEWS as readonly string[]).includes(named) ? (named as BoardView) : null;
  return {
    productionDate: isPlantDayKey(productionDate) ? productionDate : '',
    batchNo: first(params.batchNo).slice(0, 80),
    slabNo: first(params.slabNo).slice(0, 80),
    baseMaterial: first(params.baseMaterial).slice(0, 120),
    fileName: first(params.fileName).slice(0, 120),
    view,
    slabSearch: isCurrentView(view) ? parseSlabSearch(params.slabSearch) : '',
  };
}

/** Any Find a Slab field set — the KPI card chosen is not a filter. */
export function hasBoardFilters(f: BoardFilters): boolean {
  return Boolean(f.productionDate || f.batchNo || f.slabNo || f.baseMaterial || f.fileName);
}

/** Prisma condition on the slab for the Find a Slab fields. */
export function boardSlabWhere(f: BoardFilters): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  if (f.productionDate) {
    const { from, to } = plantDayRange(f.productionDate, f.productionDate);
    where.receivedDate = { gte: from, lte: to };
  }
  if (f.slabNo) where.slabNo = { contains: f.slabNo, mode: 'insensitive' };
  if (f.batchNo) where.batch = { batchNo: { contains: f.batchNo, mode: 'insensitive' } };
  if (f.baseMaterial) where.baseMaterial = { name: { contains: f.baseMaterial, mode: 'insensitive' } };
  if (f.fileName) {
    where.plannedDesign = {
      OR: [
        { fileName: { contains: f.fileName, mode: 'insensitive' } },
        { name: { contains: f.fileName, mode: 'insensitive' } },
      ],
    };
  }
  return where;
}

/** The query string — `overrides` set (or clear, with '') single keys. */
export function buildBoardQuery(f: BoardFilters, overrides: Partial<Record<keyof BoardFilters | 'page', string>> = {}): string {
  const params = new URLSearchParams();
  const values: Record<string, string> = {
    productionDate: f.productionDate,
    batchNo: f.batchNo,
    slabNo: f.slabNo,
    baseMaterial: f.baseMaterial,
    fileName: f.fileName,
    view: f.view ?? '',
    slabSearch: f.slabSearch,
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  return params.toString();
}
