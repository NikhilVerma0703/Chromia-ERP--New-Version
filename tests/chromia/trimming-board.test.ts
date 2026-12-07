import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  awaitingReprint,
  buildTrimQuery,
  hasTrimFilters,
  inCurrentView,
  matchesTrimFilters,
  parseTrimFilters,
  trimBoardKpis,
  trimBoardRows,
  trimFilterOptions,
  TRIM_BOARD_VIEWS,
  TRIM_CURRENT_VIEWS,
  TRIM_OVERALL_VIEWS,
  TRIM_VIEW_LABELS,
  type TrimBoardRecord,
} from '@/lib/chromia/trimming-board';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const d = (day: string) => new Date(`${day}T00:00:00Z`);
const attempt = (attemptNumber: number, sent?: string, received?: string, qc?: string) => ({
  attemptNumber,
  sentDate: sent ? d(sent) : null,
  receivedDate: received ? d(received) : null,
  qcAt: qc ? d(qc) : null,
});

// One record at each point of the journey, and one trimmed twice.
const board: TrimBoardRecord[] = [
  { id: 'ready', attempts: [attempt(1)] },
  { id: 'out', attempts: [attempt(1, '2026-11-01')] },
  { id: 'back', attempts: [attempt(1, '2026-11-01', '2026-11-03')] },
  { id: 'clearedA', attempts: [attempt(1, '2026-10-01', '2026-10-03', '2026-10-04')] },
  // Trimmed, cleared, graded C → Trimming again, and out on its 2nd trimming.
  { id: 'twice', attempts: [attempt(1, '2026-09-01', '2026-09-03', '2026-09-04'), attempt(2, '2026-11-10')] },
];

describe('Trimming Dashboard — eight KPIs (21 Nov 2026)', () => {
  it('has the owner’s eight cards, four Overall and four Current, in order', () => {
    expect(TRIM_OVERALL_VIEWS.map((v) => TRIM_VIEW_LABELS[v])).toEqual([
      'Total Trimming Slabs',
      'Total Slabs Sent for Trimming',
      'Total Slabs Received from Trimming',
      'Total Pending Slabs from Trimming',
    ]);
    expect(TRIM_CURRENT_VIEWS.map((v) => TRIM_VIEW_LABELS[v])).toEqual([
      'Ready for Trimming',
      'Sent for Trimming',
      'Received from Trimming',
      'Available Slabs after Trimming',
    ]);
  });

  it('Overall: Total Trimming counts each slab once; Sent and Received count every transaction (2 Dec 2026, change 5)', () => {
    const k = trimBoardKpis(board);
    expect(k.trimmed).toBe(5); // 5 slabs — "twice" once, however many trimmings
    expect(k.sent).toBe(5);
    expect(k.received).toBe(3);
    expect(k.pending).toBe(k.sent - k.received);
    expect(k.pending).toBe(2);
  });

  it('Current counts each slab once, by its latest trimming (2 Dec 2026, change 5)', () => {
    const k = trimBoardKpis(board);
    expect(k.ready).toBe(1);
    expect(k.out).toBe(2); // "out" and "twice" (its 2nd trimming)
    // Received: back and its QC after trimming not done — "back" only; "clearedA" (QC done) and "twice" (out again) are not.
    expect(k.returned).toBe(1);
    // Available: received and not reprinted — "back" has no slab (without design printing) and no reprint yet.
    expect(k.available).toBe(1);
    expect(inCurrentView(board[3], 'returned')).toBe(false);
    const ids = (['ready', 'out', 'returned'] as const).flatMap((v) => trimBoardRows(board, v).map((r) => r.recordId));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('Received and Available: by the latest trimming — QC after trimming takes the slab out (2 Dec 2026, change 5)', () => {
    const records: TrimBoardRecord[] = [
      // An earlier trimming received and never processed, then sent again: out now, not received.
      { id: 'x', attempts: [attempt(1, '2026-10-01', '2026-10-03'), attempt(2, '2026-11-01')] },
      // 2nd trimming back, its QC not done: received and available.
      { id: 'y', attempts: [attempt(1, '2026-10-01', '2026-10-03', '2026-10-04'), attempt(2, '2026-11-01', '2026-11-03')] },
    ];
    expect([trimBoardKpis(records).returned, trimBoardKpis(records).available, trimBoardKpis(records).out]).toEqual([1, 1, 1]);
    expect(trimBoardRows(records, 'available')).toEqual([{ recordId: 'y', attemptNumber: 2 }]);
  });

  it('Available = Received − reprinted: the owner’s 23 received, 12 reprinted, 11 available (7 Dec 2026)', () => {
    const at = (reprinted?: string) => ({ ...attempt(1, '2026-11-01', '2026-11-03'), reprintedAt: reprinted ? d(reprinted) : null });
    const records: TrimBoardRecord[] = [
      // 12 from the line — they carry their print: QC Awaiting, not available.
      ...Array.from({ length: 12 }, (_, i) => ({ id: `line${i}`, slabId: `slab${i}`, attempts: [at()] })),
      // 11 without design printing, back and not reprinted: Reprinting Awaiting.
      ...Array.from({ length: 11 }, (_, i) => ({ id: `plain${i}`, slabId: null, attempts: [at()] })),
    ];
    const k = trimBoardKpis(records);
    expect([k.received, k.returned, k.available]).toEqual([23, 23, 11]);
    expect(trimBoardRows(records, 'available').every((r) => r.recordId.startsWith('plain'))).toBe(true);
    // One of them reprinted: still in Received (QC Awaiting), out of Available.
    const reprinted = records.map((r) => (r.id === 'plain0' ? { ...r, attempts: [at('2026-11-04')] } : r));
    expect([trimBoardKpis(reprinted).returned, trimBoardKpis(reprinted).available]).toEqual([23, 10]);
    // Its QC done: out of both.
    const graded = records.map((r) => (r.id === 'plain0' ? { ...r, attempts: [{ ...at('2026-11-04'), qcAt: d('2026-11-05') }] } : r));
    expect([trimBoardKpis(graded).returned, trimBoardKpis(graded).available]).toEqual([22, 10]);
    expect(awaitingReprint({ slabId: null }, at())).toBe(true);
    expect(awaitingReprint({ slabId: 'slab' }, at())).toBe(false);
    expect(awaitingReprint({ slabId: null }, at('2026-11-04'))).toBe(false);
    expect(awaitingReprint({ slabId: null }, attempt(1, '2026-11-01'))).toBe(false);
  });

  it('a slab whose Trimming was corrected away: none of the Current cards; a trimming never sent counts nowhere (2 Dec 2026)', () => {
    const corrected = (attempts: ReturnType<typeof attempt>[], slabDisposition = 'STOCK'): TrimBoardRecord => ({
      id: 'c', attempts, source: 'PRODUCTION', slabId: 'slab-c', slabStatus: slabDisposition === 'TRIMMING' ? 'GRADED' : 'IN_STOCK', slabDisposition,
    });
    // Entered by mistake (never sent), corrected to Stock: not in Total Trimming, not Ready.
    const mistaken = corrected([attempt(1)]);
    expect([trimBoardKpis([mistaken]).trimmed, trimBoardKpis([mistaken]).ready]).toEqual([0, 0]);
    // Sent and back, then its QC corrected on Slab Records: the trimming happened (Sent / Received), but it is in no Current card.
    const left = corrected([attempt(1, '2026-11-01', '2026-11-03')]);
    expect([trimBoardKpis([left]).trimmed, trimBoardKpis([left]).sent, trimBoardKpis([left]).received, trimBoardKpis([left]).returned]).toEqual([1, 1, 1, 0]);
    // A 2nd trimming entered by mistake after a real 1st: the 1st still counts, the 2nd does not.
    const second = corrected([attempt(1, '2026-09-01', '2026-09-03', '2026-09-04'), attempt(2)]);
    expect([trimBoardKpis([second]).trimmed, trimBoardKpis([second]).sent, trimBoardKpis([second]).ready]).toEqual([1, 1, 0]);
    // Still in Trimming (graded C → Trimming): counted as usual.
    expect(trimBoardKpis([corrected([attempt(1)], 'TRIMMING')]).ready).toBe(1);
  });

  it('a slab first trimmed without design printing, graded since and sent to Trimming again, counts like any slab in Trimming (7 Dec 2026)', () => {
    // It keeps its first record — source WITHOUT_PRINTING — now with its slab, the 1st trimming an attempt.
    const again = (second: ReturnType<typeof attempt>, slabDisposition = 'TRIMMING'): TrimBoardRecord => ({
      id: 'w',
      attempts: [{ ...attempt(1, '2026-11-01', '2026-11-03', '2026-11-04'), reprintedAt: d('2026-11-04') }, second],
      source: 'WITHOUT_PRINTING',
      slabId: 'slab-w',
      slabStatus: slabDisposition === 'TRIMMING' ? 'GRADED' : 'IN_STOCK',
      slabDisposition,
    });
    expect(trimBoardKpis([again(attempt(2, '2026-12-07'))]).out).toBe(1);
    // Back from its 2nd trimming: it carries its print — Received, QC Awaiting, not Available.
    const back = again(attempt(2, '2026-12-07', '2026-12-08'));
    expect([trimBoardKpis([back]).returned, trimBoardKpis([back]).available]).toEqual([1, 0]);
    // Its QC corrected away from Trimming on Slab Records before the 2nd trimming's QC: in no Current card.
    const left = again(attempt(2, '2026-12-07', '2026-12-08'), 'STOCK');
    expect(TRIM_CURRENT_VIEWS.map((view) => inCurrentView(left, view))).toEqual(TRIM_CURRENT_VIEWS.map(() => false));
    expect(trimBoardKpis([left]).received).toBe(2);
    // Its 1st trimming, before it had a slab, waits for its reprint as before.
    expect(trimBoardKpis([{ id: 'w1', attempts: [attempt(1, '2026-11-01', '2026-11-03')], source: 'WITHOUT_PRINTING', slabId: null }]).available).toBe(1);
  });

  it('the Downloads Trimming Slabs KPI counts every record whose slab is in Trimming, whatever its source (7 Dec 2026)', () => {
    const repo = read('src/lib/chromia/server/repositories/trimming-repository.ts');
    const place = repo.slice(repo.indexOf('export async function trimmingPlaceSlabIds'), repo.indexOf('export function rowForAttempt'));
    expect(place).toMatch(/slab: \{ AND: \[await physicalSlabWhere\(\), \{ status: SlabStatus\.GRADED, currentDisposition: Disposition\.TRIMMING \}\] \}/);
    expect(place).not.toMatch(/source:/);
  });

  it('every card’s count is exactly the rows it shows', () => {
    const k = trimBoardKpis(board);
    for (const view of TRIM_BOARD_VIEWS) expect(trimBoardRows(board, view).length).toBe(k[view]);
  });

  it('an Overall card lists each attempt; a Current card each slab once', () => {
    expect(trimBoardRows(board, 'sent').filter((r) => r.recordId === 'twice').map((r) => r.attemptNumber)).toEqual([2, 1]);
    expect(trimBoardRows(board, 'out').map((r) => r.recordId)).toEqual(['out', 'twice']);
    expect(trimBoardRows(board, null)).toHaveLength(board.length);
    expect(trimBoardRows(board, null).find((r) => r.recordId === 'twice')?.attemptNumber).toBe(2);
  });
});

describe('Trimming → Find a Slab', () => {
  const row = {
    productionDate: new Date('2026-11-20T18:30:00Z'), // 21 Nov, plant day start
    batchNo: 'B-117',
    slabNo: 'S-2045',
    baseMaterial: 'Statuario',
    fileName: 'Calacatta Gold.tif',
  };

  it('reads the five fields and a card, and ignores junk', () => {
    const f = parseTrimFilters({ productionDate: 'nope', batchNo: ' B-117 ', slabNo: '2045', view: 'bogus' });
    expect(f.productionDate).toBe('');
    expect(f.batchNo).toBe('B-117');
    expect(f.view).toBeNull();
    expect(hasTrimFilters(f)).toBe(true);
    expect(hasTrimFilters(parseTrimFilters({ view: 'out' }))).toBe(false);
  });

  it('all five fields work together, each a case-blind contains', () => {
    const all = parseTrimFilters({ productionDate: '2026-11-21', batchNo: 'b-117', slabNo: '2045', baseMaterial: 'statu', fileName: 'gold' });
    expect(matchesTrimFilters(row, all)).toBe(true);
    expect(matchesTrimFilters(row, { ...all, productionDate: '2026-11-20' })).toBe(false);
    expect(matchesTrimFilters(row, { ...all, slabNo: '9999' })).toBe(false);
    expect(matchesTrimFilters({ ...row, fileName: null }, { ...all, fileName: 'gold' })).toBe(false);
    expect(matchesTrimFilters({ ...row, productionDate: null }, parseTrimFilters({}))).toBe(true);
  });

  it('offers the values on the rows, and keeps the card through a search', () => {
    expect(trimFilterOptions([row, { ...row, slabNo: 'S-10' }]).slabNos).toEqual(['S-10', 'S-2045']);
    const f = parseTrimFilters({ slabNo: 'S-1', view: 'ready' });
    expect(buildTrimQuery(f)).toBe('slabNo=S-1&view=ready');
    expect(buildTrimQuery(f, { view: '' })).toBe('slabNo=S-1');
  });
});

describe('Trimming page — four sections, in the owner’s order', () => {
  const page = read('src/app/chromia/trimming/page.tsx');

  it('Dashboard, Trimming Without Design Printing, Find a Slab, Trimming Records', () => {
    const at = ['title="Dashboard"', '<WithoutPrintingForm', '<TrimmingFindASlab', 'title="Trimming Records"'].map((s) => page.indexOf(s));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('Find a Slab narrows the one Trimming Records table — no second table', () => {
    expect(page.match(/<table/g)).toHaveLength(1);
    const form = read('src/app/chromia/trimming/find-a-slab.tsx');
    for (const name of ['productionDate', 'batchNo', 'slabNo', 'baseMaterial', 'fileName']) expect(form).toContain(`name="${name}"`);
    expect(form).toContain('Clear Filters');
    expect(form).toContain('Apply Filters');
    expect(form).toContain('action={APP_ROUTES.trimming}');
  });
});
