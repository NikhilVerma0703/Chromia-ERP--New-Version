/**
 * Recalibration board — what the Recalibration page counts and lists
 * (27 Oct 2026). Pure: the repository hands in each slab's saved trips and
 * QC outcome, and everything here is arithmetic on them, so the KPIs, the
 * card a user clicks and the rows under it cannot disagree.
 *
 * WHICH SLABS: those QC sent to recalibration — Grade C → Recalibration at
 * Slab Entry (or again after a pass) — with every trip they have made.
 *
 * EIGHT KPIs IN TWO SECTIONS (19 Nov 2026, the owner's definitions):
 *
 *   OVERALL STATUS — history: EVENTS, so a slab's repeat attempts count again.
 *     Total Recalibrated Slabs   every recalibration record — each time QC sent
 *                                a slab to recalibration, sent yet or not;
 *     Total Sent                 every record with a sent date;
 *     Total Received             every record with a received date;
 *     Total Pending              Sent − Received: the attempts still out (a
 *                                trip cannot be received before it is sent —
 *                                saveTrip refuses).
 *
 *   CURRENT STATUS — now.
 *     Ready for Recalibration    awaiting its FIRST send ("Ready for
 *                                Recalibration"); a slab waiting for a 2nd or
 *                                later send is in no card (the owner's choice);
 *     Sent for Recalibration     out at recalibration now, on any attempt;
 *     Received from Recalibration (1 Dec 2026, change 7 — the owner's
 *                                definition) every SLAB received back from
 *                                recalibration, on any attempt (1st to 5th),
 *                                counted once however many times it came back.
 *                                Once received it stays here — reprinted, QC
 *                                awaiting, graded, sent on — its Current
 *                                Status saying where it has got to, so a
 *                                reprinted slab's QC is still reached from
 *                                this list (receivedSlab);
 *     Available after Recal.     the received slabs whose latest receipt is
 *                                still waiting to be reprinted: Received minus
 *                                the received slabs already reprinted (or sent
 *                                on from Received through SENT TO, or written
 *                                off). Falls as slabs are reprinted while
 *                                Received stays (availableTrip).
 *     Rejected Slabs             (1 Dec 2026) slabs rejected from Received
 *                                from Recalibration (SENT TO → Reject) and
 *                                not reprinted since.
 *   Ready, Sent and Rejected are where a slab is now, each slab in at most one
 *   (currentPositionOf). Received is cumulative — a slab received once is also
 *   in Ready / Sent / Rejected when it gets there again — and Available is a
 *   part of Received: Available ≤ Received, always.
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
 * Where a slab is NOW, as one Current Status card — or null for none
 * (cleared, written off, waiting for a 2nd or later send, or on the line with
 * no recalibration behind it). Each slab is in at most one card, so the four
 * never count a slab twice between them.
 */
export function currentPositionOf(slab: BoardSlab): CurrentView | null {
  const stage = stageOf(slab);
  switch (stage) {
    case 'AWAITING_SEND':
      // First time only: never sent ("Ready for Recalibration").
      return attemptsUsed(slab.trips) === 0 ? 'ready' : null;
    case 'OUT':
      return 'out';
    case 'RETURNED':
      return 'returned';
    case 'REJECTED':
      return 'rejected';
    default:
      // Available is counted by receipt, not by where the slab is (availableTrip).
      return null;
  }
}

/**
 * Received from Recalibration (change 7): has this slab ever come back from
 * recalibration? Any attempt, counted once — it stays counted after it is
 * reprinted, graded or sent on.
 */
export function receivedSlab(slab: BoardSlab): boolean {
  return slab.trips.some((trip) => Boolean(trip.sentDate && trip.receivedDate));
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

/** Does this trip belong in an OVERALL view? Each is one event, counted by its own record. */
function inOverallView(trip: Trip, view: OverallView): boolean {
  const sent = Boolean(trip.sentDate);
  const back = sent && Boolean(trip.receivedDate);
  switch (view) {
    case 'recalibrated':
      return true;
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

/** The eight KPIs — each the number of rows its card shows (boardRows). */
export function boardKpis(slabs: readonly BoardSlab[]): BoardKpis {
  const kpis = Object.fromEntries(BOARD_VIEWS.map((v) => [v, 0])) as BoardKpis;
  for (const slab of slabs) {
    for (const trip of slab.trips) for (const view of OVERALL_VIEWS) if (inOverallView(trip, view)) kpis[view] += 1;
    // Received is cumulative (change 7); the other cards are where the slab is now.
    const position = currentPositionOf(slab);
    if (position && position !== 'returned') kpis[position] += 1;
    if (receivedSlab(slab)) kpis.returned += 1;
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
    } else if (isOverall(view)) {
      for (const trip of [...slab.trips].sort(byAttemptDesc)) {
        if (inOverallView(trip, view)) rows.push({ slabId: slab.id, attemptNumber: trip.attemptNumber });
      }
    } else if (view === 'available') {
      // The slab's latest receipt, still waiting for reprinting.
      const receipt = latestReceipt(slab);
      if (receipt && availableTrip(slab, receipt)) rows.push({ slabId: slab.id, attemptNumber: receipt.attemptNumber });
    } else if (view === 'returned') {
      // Every slab ever received, on its latest receipt (change 7).
      const receipt = latestReceipt(slab);
      if (receipt) rows.push({ slabId: slab.id, attemptNumber: receipt.attemptNumber });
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
