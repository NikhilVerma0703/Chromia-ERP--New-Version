/**
 * Trimming board — what the Trimming page's Dashboard counts and lists
 * (21 Nov 2026). Pure, like recalibration-board.ts: the repository hands in
 * each Trimming record with every attempt it has made, and everything here is
 * arithmetic on them, so the KPIs, the card a user clicks and the rows under
 * it cannot disagree.
 *
 * WHICH RECORDS: the rows of Trimming Records — every slab graded C →
 * Trimming on Slab Entry, and every slab entered under Trimming Without
 * Design Printing. A record is its slab's LATEST trimming; an earlier one,
 * finished before the slab was sent to Trimming again, is kept as an attempt
 * (chromia_trimming_attempt, 0011). Attempts are numbered 1, 2, … in order.
 *
 * EIGHT KPIs IN TWO SECTIONS — the owner's FINAL definitions (2 Dec 2026,
 * change 5, the same principles as Recalibration's):
 *
 *   OVERALL STATUS — history.
 *     Total Trimming Slabs     every SLAB that entered Trimming, ONCE however
 *                              many attempts — not one whose Trimming was
 *                              entered by mistake and corrected away before it
 *                              was sent (withdrawnLatest);
 *     Total Sent               every Sent Date, any attempt — TRANSACTIONS;
 *     Total Received           every Received Date, the same way;
 *     Total Pending            Sent − Received (transactions).
 *
 *   CURRENT STATUS — now: SLABS, by their latest attempt, each slab once, in
 *   one of Ready / Sent / Received at most; none at all once its slab has left
 *   Trimming without a QC after trimming (corrected on Slab Records — movedOn).
 *     Ready for Trimming       marked for Trimming, not sent yet — Grade C →
 *                              Trimming (after a recalibration QC too) and
 *                              Without Design Printing;
 *     Sent for Trimming        out at trimming, until its receipt is saved;
 *     Received from Trimming   back, and its QC Report after trimming not
 *                              saved yet — reprinted or not. That QC takes it
 *                              out, to Stock, Sample Cutting, Ready for
 *                              Recalibration or Ready for Trimming again;
 *     Available after Trimming received and NOT reprinted yet — Received minus
 *                              the received slabs already reprinted (the
 *                              owner, 7 Dec 2026). A slab from the line (graded
 *                              C → Trimming) comes back carrying its print: it
 *                              is reprinted, "QC Awaiting", in Received only. A
 *                              slab trimmed WITHOUT design printing comes back
 *                              unprinted: "Reprinting Awaiting", in Received
 *                              and Available, until its print is recorded
 *                              (chromia_trimming.reprinted_at, 0016).
 *                              (2 Dec 2026, change 5 read Available as equal to
 *                              Received; the owner's 23 received / 12 reprinted
 *                              / 11 available replaced that.)
 */
import { parseSlabSearch } from '@/lib/chromia/kpi-slab-search';
import { isPlantDayKey, plantDayRange } from '@/lib/chromia/plant-time';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';

/** OVERALL STATUS — events, from the beginning. */
export const TRIM_OVERALL_VIEWS = ['trimmed', 'sent', 'received', 'pending'] as const;
/** CURRENT STATUS — slabs, where they are now. */
export const TRIM_CURRENT_VIEWS = ['ready', 'out', 'returned', 'available'] as const;
export const TRIM_BOARD_VIEWS = [...TRIM_OVERALL_VIEWS, ...TRIM_CURRENT_VIEWS] as const;
export type TrimOverallView = (typeof TRIM_OVERALL_VIEWS)[number];
export type TrimCurrentView = (typeof TRIM_CURRENT_VIEWS)[number];
export type TrimBoardView = (typeof TRIM_BOARD_VIEWS)[number];

export const TRIM_VIEW_LABELS: Record<TrimBoardView, string> = {
  trimmed: 'Total Trimming Slabs',
  sent: 'Total Slabs Sent for Trimming',
  received: 'Total Slabs Received from Trimming',
  pending: 'Total Pending Slabs from Trimming',
  ready: 'Ready for Trimming',
  out: 'Sent for Trimming',
  returned: 'Received from Trimming',
  available: 'Available Slabs after Trimming',
};

/** One trimming of a slab — an earlier attempt, or the record's own (the latest). */
export interface TrimAttempt {
  attemptNumber: number;
  sentDate: Date | string | null;
  receivedDate: Date | string | null;
  qcAt: Date | string | null;
  /** Reprinted after this trimming — a slab without design printing (7 Dec 2026, 0016). */
  reprintedAt?: Date | string | null;
}

export interface TrimBoardRecord {
  id: string;
  /** Every attempt, oldest first; the last is the record's own. */
  attempts: readonly TrimAttempt[];
  /** PRODUCTION or WITHOUT_PRINTING — with the slab's place, to see one that left Trimming (2 Dec 2026). */
  source?: string;
  slabId?: string | null;
  slabStatus?: string | null;
  slabDisposition?: string | null;
}

/**
 * Has the slab left Trimming WITHOUT a QC Report after its latest trimming
 * (2 Dec 2026, change 5)? A slab whose QC was corrected away from C → Trimming
 * on Slab Records: it is in none of the Current Status cards. Any record with
 * a slab (7 Dec 2026) — a slab first trimmed without design printing, graded
 * since and sent to Trimming again, keeps its first record and its source.
 */
export function movedOn(record: TrimBoardRecord): boolean {
  const now = record.attempts[record.attempts.length - 1];
  return (
    // …whose place is known (every row the Trimming page reads carries it).
    Boolean(record.slabId) &&
    Boolean(record.slabStatus) &&
    !(record.slabStatus === 'GRADED' && record.slabDisposition === 'TRIMMING') &&
    Boolean(now) &&
    !now!.qcAt
  );
}

/**
 * The attempts that count (change 5): all of them, except a latest one that
 * was never sent before its slab left Trimming — a Trimming entered by mistake
 * and corrected away, which never happened.
 */
export function countedAttempts(record: TrimBoardRecord): readonly TrimAttempt[] {
  const now = record.attempts[record.attempts.length - 1];
  return movedOn(record) && now && !now.sentDate ? record.attempts.slice(0, -1) : record.attempts;
}

export type TrimBoardKpis = Record<TrimBoardView, number>;

/** One table row: a record, and the attempt the row is about. */
export interface TrimBoardRow {
  recordId: string;
  attemptNumber: number;
}

const latest = (record: TrimBoardRecord): TrimAttempt | undefined => record.attempts[record.attempts.length - 1];

/** Is this record's slab in a Current Status card now? (By its latest attempt; none once it has moved on.) */
export function inCurrentView(record: TrimBoardRecord, view: TrimCurrentView): boolean {
  const now = latest(record);
  if (!now || movedOn(record)) return false;
  const sent = Boolean(now.sentDate);
  const back = sent && Boolean(now.receivedDate);
  switch (view) {
    case 'ready':
      return !sent;
    case 'out':
      return sent && !back;
    case 'returned':
      // Back, and its QC after trimming not saved yet (change 5) — reprinted or not.
      return receivedAwaitingQc(now);
    case 'available':
      // …and not reprinted yet (7 Dec 2026).
      return awaitingReprint(record, now);
  }
}

/** Received from Trimming (change 5): this trimming came back and its QC Report after trimming is not saved yet. */
export function receivedAwaitingQc(attempt: Pick<TrimAttempt, 'sentDate' | 'receivedDate' | 'qcAt'>): boolean {
  return Boolean(attempt.sentDate && attempt.receivedDate && !attempt.qcAt);
}

/**
 * Available after Trimming (7 Dec 2026): back, QC not done, and NOT reprinted
 * yet. Only a slab trimmed without design printing waits for a reprint — no
 * Chromia slab behind its record yet, and no reprint recorded. A record with a
 * slab is a slab printed on the line (graded C → Trimming, or a slab without
 * printing graded since and trimmed again): it comes back carrying its print.
 */
export function awaitingReprint(
  record: { slabId?: string | null },
  attempt: Pick<TrimAttempt, 'sentDate' | 'receivedDate' | 'qcAt' | 'reprintedAt'>,
): boolean {
  return receivedAwaitingQc(attempt) && !record.slabId && !attempt.reprintedAt;
}

/** Does this attempt belong in an OVERALL transaction view (Sent, Received, Pending)? */
function inOverallView(attempt: TrimAttempt, view: Exclude<TrimOverallView, 'trimmed'>): boolean {
  const sent = Boolean(attempt.sentDate);
  const back = sent && Boolean(attempt.receivedDate);
  switch (view) {
    case 'sent':
      return sent;
    case 'received':
      return back;
    case 'pending':
      return sent && !back;
  }
}

const isOverall = (view: TrimBoardView): view is TrimOverallView => (TRIM_OVERALL_VIEWS as readonly string[]).includes(view);

/** A Current Status card — the four whose list has Search by Slab Number (30 Nov 2026). */
export const isTrimCurrentView = (view: TrimBoardView | null): view is TrimCurrentView =>
  view !== null && (TRIM_CURRENT_VIEWS as readonly string[]).includes(view);

/** The rows for a view: a record per row (no view, or a Current card), an attempt per row (an Overall card), newest attempt first. */
export function trimBoardRows(records: readonly TrimBoardRecord[], view: TrimBoardView | null): TrimBoardRow[] {
  const rows: TrimBoardRow[] = [];
  for (const record of records) {
    const now = latest(record);
    if (!now) continue;
    const counted = countedAttempts(record);
    if (view === null) {
      rows.push({ recordId: record.id, attemptNumber: now.attemptNumber });
    } else if (view === 'trimmed') {
      // The slab once (change 5), on its latest counted attempt.
      const last = counted[counted.length - 1];
      if (last) rows.push({ recordId: record.id, attemptNumber: last.attemptNumber });
    } else if (isOverall(view)) {
      for (const attempt of [...counted].reverse()) {
        if (inOverallView(attempt, view)) rows.push({ recordId: record.id, attemptNumber: attempt.attemptNumber });
      }
    } else if (inCurrentView(record, view)) {
      rows.push({ recordId: record.id, attemptNumber: now.attemptNumber });
    }
  }
  return rows;
}

/** The eight KPIs — each the number of rows its card shows (trimBoardRows), so a card and its list never disagree. */
export function trimBoardKpis(records: readonly TrimBoardRecord[]): TrimBoardKpis {
  return Object.fromEntries(TRIM_BOARD_VIEWS.map((view) => [view, trimBoardRows(records, view).length])) as TrimBoardKpis;
}

// ─────────────────────────────────────────────────────────── Find a Slab ───

export interface TrimFilters {
  productionDate: string;
  batchNo: string;
  slabNo: string;
  baseMaterial: string;
  fileName: string;
  view: TrimBoardView | null;
  /**
   * Search by Slab Number in the chosen Current Status card's list (30 Nov
   * 2026, lib/chromia/kpi-slab-search.ts) — empty unless a Current card is
   * chosen. Not a Find a Slab field: it narrows that card's rows only.
   */
  slabSearch: string;
}

/** What Find a Slab reads of a Trimming record's row. */
export interface TrimFilterable {
  productionDate: Date | null;
  batchNo: string;
  slabNo: string;
  baseMaterial: string;
  fileName: string | null;
}

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? '').trim();
  return (value ?? '').trim();
}

export function parseTrimFilters(params: RawSearchParams): TrimFilters {
  const productionDate = first(params.productionDate);
  const named = first(params.view);
  const view = (TRIM_BOARD_VIEWS as readonly string[]).includes(named) ? (named as TrimBoardView) : null;
  return {
    productionDate: isPlantDayKey(productionDate) ? productionDate : '',
    batchNo: first(params.batchNo).slice(0, 80),
    slabNo: first(params.slabNo).slice(0, 80),
    baseMaterial: first(params.baseMaterial).slice(0, 120),
    fileName: first(params.fileName).slice(0, 120),
    view,
    slabSearch: isTrimCurrentView(view) ? parseSlabSearch(params.slabSearch) : '',
  };
}

/** Any Find a Slab field set — the KPI card chosen is not a filter. */
export function hasTrimFilters(f: TrimFilters): boolean {
  return Boolean(f.productionDate || f.batchNo || f.slabNo || f.baseMaterial || f.fileName);
}

const has = (value: string | null | undefined, wanted: string) => !wanted || (value ?? '').toLowerCase().includes(wanted.toLowerCase());

/** Does a row match every Find a Slab field set? (Each a case-blind "contains"; the date its plant day.) */
export function matchesTrimFilters(row: TrimFilterable, f: TrimFilters): boolean {
  if (f.productionDate) {
    if (!row.productionDate) return false;
    const { from, to } = plantDayRange(f.productionDate, f.productionDate);
    const at = row.productionDate.getTime();
    if (at < from.getTime() || at > to.getTime()) return false;
  }
  return has(row.batchNo, f.batchNo) && has(row.slabNo, f.slabNo) && has(row.baseMaterial, f.baseMaterial) && has(row.fileName, f.fileName);
}

/** The type-ahead choices of Find a Slab — the values on the Trimming Records rows. */
export function trimFilterOptions(rows: readonly TrimFilterable[]) {
  const sorted = (values: (string | null | undefined)[]) =>
    [...new Set(values.filter((v): v is string => Boolean(v && v.trim())))].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
    );
  return {
    batchNos: sorted(rows.map((r) => r.batchNo)),
    slabNos: sorted(rows.map((r) => r.slabNo)),
    baseMaterials: sorted(rows.map((r) => r.baseMaterial)),
    fileNames: sorted(rows.map((r) => r.fileName)),
  };
}

/** The query string — `overrides` set (or clear, with '') single keys. */
export function buildTrimQuery(f: TrimFilters, overrides: Partial<Record<keyof TrimFilters, string>> = {}): string {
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
