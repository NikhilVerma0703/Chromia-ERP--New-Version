import { ChromiaDisposition as Disposition, ChromiaSlabStatus as SlabStatus, ChromiaTrimmingSource as TrimmingSource, type Prisma } from '@prisma/client';

import { prisma } from '@/lib/chromia/db';
import { searchBySlabNo } from '@/lib/chromia/kpi-slab-search';
import { physicalSlabWhere } from '@/lib/chromia/server/repositories/physical-slabs';
import { currentStatusOf } from '@/lib/chromia/current-status';
import { trimmingStage, trimmingStatus, type TrimmingStage } from '@/lib/chromia/trimming';
import {
  awaitingReprint,
  matchesTrimFilters,
  trimBoardKpis,
  trimBoardRows,
  trimFilterOptions,
  type TrimAttempt,
  type TrimBoardKpis,
  type TrimFilters,
} from '@/lib/chromia/trimming-board';

/**
 * Trimming — data access (7 Nov 2026; the records, 0008).
 *
 * Every row of the Trimming table is a chromia_trimming record:
 *   PRODUCTION        a slab graded C → Trimming on Slab Entry — opened by
 *                     the QC save itself (applyIntakeGrade), so a slab graded
 *                     so is in this table without anybody adding it;
 *   WITHOUT_PRINTING  entered on the Trimming page, for a slab that never
 *                     went on the line.
 *
 * A PRODUCTION row is shown while its slab is graded C → Trimming, and for
 * good once its QC Report after trimming is saved (its Current Status then
 * says where the slab is now — In Stock, Dispatched … — change 5). A slab whose QC was corrected
 * away from Trimming before anything was trimmed leaves the table.
 */

const SLAB_FIELDS = {
  id: true,
  slabNo: true,
  status: true,
  receivedDate: true,
  currentThicknessMm: true,
  currentGrade: true,
  currentDisposition: true,
  remarks: true,
  deletedAt: true,
  batch: { select: { batchNo: true } },
  baseMaterial: { select: { name: true } },
  plannedDesign: { select: { name: true, fileName: true } },
  cycles: {
    orderBy: { cycleNumber: 'desc' },
    take: 1,
    select: { inTime: true, design: { select: { fileName: true } } },
  },
  // Its trips, for its one Current Status (change 5).
  recalibrations: { orderBy: { attemptNumber: 'asc' }, select: { attemptNumber: true, sentDate: true, receivedDate: true, restartedAt: true, sentTo: true } },
} as const;

const RECORD_FIELDS = {
  id: true,
  source: true,
  slabId: true,
  slabNo: true,
  batchNo: true,
  baseMaterial: true,
  fileName: true,
  productionDate: true,
  inTime: true,
  thicknessMm: true,
  remarks: true,
  trimFromMm: true,
  trimToMm: true,
  sentDate: true,
  receivedDate: true,
  qcGrade: true,
  qcDisposition: true,
  qcAt: true,
  reprintedAt: true,
  createdAt: true,
  slab: { select: SLAB_FIELDS },
  // Earlier trimmings of the slab (0011), for the Dashboard's attempt counts.
  attempts: {
    orderBy: { attemptNumber: 'asc' },
    select: {
      attemptNumber: true,
      trimFromMm: true,
      trimToMm: true,
      sentDate: true,
      receivedDate: true,
      qcGrade: true,
      qcDisposition: true,
      qcAt: true,
      reprintedAt: true,
    },
  },
} satisfies Prisma.ChromiaTrimmingSelect;

type StoredRecord = Prisma.ChromiaTrimmingGetPayload<{ select: typeof RECORD_FIELDS }>;

const mm = (value: Prisma.Decimal | null | undefined) => (value === null || value === undefined ? null : Number(value));

/** The Trimming table: production rows still in Trimming or trimmed, and every without-printing row. */
const VISIBLE: Prisma.ChromiaTrimmingWhereInput = {
  OR: [
    { source: TrimmingSource.WITHOUT_PRINTING },
    { slab: { deletedAt: null, status: SlabStatus.GRADED, currentDisposition: Disposition.TRIMMING } },
    { qcAt: { not: null }, slab: { deletedAt: null } },
    // A slab that left Trimming by a QC correction keeps its real trimming
    // history — a trimming it was sent on, or an earlier attempt (2 Dec 2026,
    // change 5); one never sent (entered by mistake) still leaves the table.
    { slab: { deletedAt: null }, OR: [{ sentDate: { not: null } }, { attempts: { some: {} } }] },
  ],
};

export interface TrimmingRow {
  id: string;
  source: TrimmingSource;
  /** The Chromia slab, once there is one (always for PRODUCTION). */
  slabId: string | null;
  productionDate: Date | null;
  batchNo: string;
  slabNo: string;
  baseMaterial: string;
  fileName: string | null;
  thicknessMm: number | null;
  /** The slab's own In-time, "HH:MM" (a production slab's latest pass). */
  inTime: Date | string | null;
  remarks: string | null;
  trimFromMm: number | null;
  trimToMm: number | null;
  sentDate: Date | null;
  receivedDate: Date | null;
  qcGrade: string | null;
  qcDisposition: string | null;
  /** Reprinted after this trimming — a slab without design printing (7 Dec 2026, 0016). */
  reprintedAt: Date | null;
  /** Back and not reprinted yet — Available Slabs after Trimming, "Reprinting Awaiting" (7 Dec 2026). */
  awaitingReprint: boolean;
  /** Where the slab is now — the slab's own status, for one already graded. */
  slabStatus: SlabStatus | null;
  slabDisposition: string | null;
  stage: TrimmingStage;
  status: string;
  createdAt: Date;
  /** Which trimming of the slab this is — 1 unless it was sent to Trimming again. */
  attemptNumber: number;
  /** Every trimming of the slab, oldest first; the last is this record's own. */
  attempts: TrimmingAttemptRow[];
}

/** One trimming of a slab, as its row shows it. */
export interface TrimmingAttemptRow extends TrimAttempt {
  trimFromMm: number | null;
  trimToMm: number | null;
  sentDate: Date | null;
  receivedDate: Date | null;
  qcGrade: string | null;
  qcDisposition: string | null;
  qcAt: Date | null;
  reprintedAt: Date | null;
}

function shape(record: StoredRecord): TrimmingRow {
  const slab = record.slab && !record.slab.deletedAt ? record.slab : null;
  const cycle = slab?.cycles[0];
  // Back and not reprinted yet (7 Dec 2026): only a slab trimmed without design printing.
  const waiting = awaitingReprint({ slabId: slab?.id ?? null }, record);
  const state = {
    trimFromMm: mm(record.trimFromMm),
    trimToMm: mm(record.trimToMm),
    sentDate: record.sentDate,
    receivedDate: record.receivedDate,
    qcGrade: record.qcGrade,
    qcDisposition: record.qcDisposition,
    awaitingReprint: waiting,
  };
  const earlier: TrimmingAttemptRow[] = record.attempts.map((a) => ({
    attemptNumber: a.attemptNumber,
    trimFromMm: mm(a.trimFromMm),
    trimToMm: mm(a.trimToMm),
    sentDate: a.sentDate,
    receivedDate: a.receivedDate,
    qcGrade: a.qcGrade,
    qcDisposition: a.qcDisposition,
    qcAt: a.qcAt,
    reprintedAt: a.reprintedAt,
  }));
  const attemptNumber = (earlier[earlier.length - 1]?.attemptNumber ?? 0) + 1;
  return {
    id: record.id,
    source: record.source,
    slabId: slab?.id ?? null,
    // Once there is a slab, its own record is the truth; until then, the row's.
    productionDate: slab ? slab.receivedDate : record.productionDate,
    batchNo: slab ? slab.batch.batchNo : (record.batchNo ?? ''),
    slabNo: slab ? slab.slabNo : (record.slabNo ?? ''),
    baseMaterial: slab ? slab.baseMaterial.name : (record.baseMaterial ?? ''),
    fileName: slab ? (cycle?.design?.fileName ?? slab.plannedDesign?.fileName ?? slab.plannedDesign?.name ?? null) : record.fileName,
    thicknessMm: slab ? mm(slab.currentThicknessMm) : mm(record.thicknessMm),
    inTime: slab ? (cycle?.inTime ?? null) : record.inTime,
    remarks: slab ? slab.remarks : record.remarks,
    ...state,
    reprintedAt: record.reprintedAt,
    slabStatus: slab?.status ?? null,
    slabDisposition: slab?.currentDisposition ?? null,
    stage: trimmingStage(state),
    // One Current Status everywhere (change 5): a row with a slab says where the
    // slab is now (Ready for Trimming … or, once graded after trimming, In Stock,
    // Dispatched, Ready for Recalibration …); one without a slab yet, its trimming.
    status: slab ? currentStatusOf(slab, slab.recalibrations, state).label : trimmingStatus(state),
    createdAt: record.createdAt,
    attemptNumber,
    attempts: [...earlier, { attemptNumber, ...state, qcAt: record.qcAt, reprintedAt: record.reprintedAt }],
  };
}

/** Every row of the Trimming table, the latest entries first. */
export async function listTrimmingRecords(): Promise<TrimmingRow[]> {
  const records = await prisma.chromiaTrimming.findMany({
    where: VISIBLE,
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    select: RECORD_FIELDS,
  });
  return records.map(shape);
}

/** One Trimming record, for its slab page — null when it is not in the table. */
export async function loadTrimmingRecord(id: string): Promise<TrimmingRow | null> {
  const record = await prisma.chromiaTrimming.findFirst({ where: { AND: [{ id }, VISIBLE] }, select: RECORD_FIELDS });
  return record ? shape(record) : null;
}

/**
 * The slabs in Trimming right now — the Dashboard's Trimming place (GRADED,
 * outcome TRIMMING). The audit holds the two to one another.
 *
 * Every record with its slab there, whatever its source (7 Dec 2026): a slab
 * first trimmed without design printing keeps that record when it is graded
 * C → Trimming again later (openTrimmingRecord), and is in Trimming as much as
 * a production slab. A record with no slab yet is never in the place.
 */
export async function trimmingPlaceSlabIds(): Promise<string[]> {
  // Each physical slab once (physical-slabs.ts), as the Dashboard counts it —
  // and as the Downloads Trimming Slabs KPI shows it (change 8).
  const rows = await prisma.chromiaTrimming.findMany({
    where: {
      slab: { AND: [await physicalSlabWhere(), { status: SlabStatus.GRADED, currentDisposition: Disposition.TRIMMING }] },
    },
    select: { slabId: true },
  });
  return rows.map((row) => row.slabId as string);
}

/** A Trimming Records row for one attempt — the record's details, that attempt's trimming. */
export function rowForAttempt(row: TrimmingRow, attemptNumber: number): TrimmingRow {
  const attempt = row.attempts.find((a) => a.attemptNumber === attemptNumber);
  if (!attempt || attemptNumber === row.attemptNumber) return row;
  const state = {
    trimFromMm: attempt.trimFromMm,
    trimToMm: attempt.trimToMm,
    sentDate: attempt.sentDate,
    receivedDate: attempt.receivedDate,
    qcGrade: attempt.qcGrade,
    qcDisposition: attempt.qcDisposition,
    // An earlier attempt is finished (its QC is saved), so it waits for nothing.
    awaitingReprint: false,
  };
  // An earlier attempt's row keeps the slab's Current Status — one slab, one status (change 5).
  return {
    ...row,
    ...state,
    reprintedAt: attempt.reprintedAt,
    attemptNumber,
    stage: trimmingStage(state),
    status: row.slabId ? row.status : trimmingStatus(state),
  };
}

/**
 * The Trimming page, once (21 Nov 2026): the eight Dashboard KPIs over every
 * record (never narrowed by Find a Slab, as on Recalibration), and the
 * Trimming Records rows — the chosen KPI card's, narrowed by Find a Slab.
 *
 * Search by Slab Number (30 Nov 2026): with a Current Status card chosen, its
 * rows narrow further to the slab numbers containing the search — that card's
 * rows only, so a slab of another card is never shown. `inView` is the card's
 * rows before the search, for "3 of 108".
 */
export async function loadTrimmingBoard(filters: TrimFilters): Promise<{
  kpis: TrimBoardKpis;
  rows: TrimmingRow[];
  /** The chosen card's rows (Find a Slab applied) before Search by Slab Number. */
  inView: number;
  /** How many records there are in all — the header's count. */
  records: number;
  options: ReturnType<typeof trimFilterOptions>;
}> {
  const all = await listTrimmingRecords();
  const kpis = trimBoardKpis(all);
  const matching = all.filter((row) => matchesTrimFilters(row, filters));
  const byId = new Map(matching.map((row) => [row.id, row]));
  const inView = trimBoardRows(matching, filters.view).map((r) => rowForAttempt(byId.get(r.recordId)!, r.attemptNumber));
  const rows = searchBySlabNo(inView, (row) => row.slabNo, filters.slabSearch);
  return { kpis, rows, inView: inView.length, records: all.length, options: trimFilterOptions(all) };
}
