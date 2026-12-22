import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PLACE_COLORS, PLACE_LABELS, PRODUCTION_PLACES, placeOf } from '@/lib/chromia/constants/production-places';
import { currentStatusOf } from '@/lib/chromia/current-status';
import { availableTrip, boardKpis, boardRows, CURRENT_VIEWS, currentPositionOf, type BoardSlab } from '@/lib/chromia/recalibration-board';
import { stageOf, statusLabel } from '@/lib/chromia/recalibration-flow';
import {
  REJECTION_REASON_LABELS,
  REJECTION_REASONS,
  SENT_TO_BY_VIEW,
  SENT_TO_LABELS,
  sentToAllowed,
  sentToDateError,
} from '@/lib/chromia/recalibration-sent-to';
import { sectionOfSlab, SLAB_SECTION_MESSAGES } from '@/lib/chromia/slab-section';
import { slabStatusView } from '@/lib/chromia/slab-status-label';
import { recalibrationSentToSchema } from '@/lib/chromia/validation/recalibration-sent-to';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const d = (day: string) => new Date(`${day}T00:00:00Z`);
const trip = (attemptNumber: number, sent?: string, received?: string, restarted?: string, sentTo?: string) => ({
  attemptNumber,
  sentDate: sent ? d(sent) : null,
  receivedDate: received ? d(received) : null,
  restartedAt: restarted ? d(restarted) : null,
  sentTo: sentTo ?? null,
});
const slab = (id: string, disposition: string | null, trips: ReturnType<typeof trip>[], writtenOff = false): BoardSlab => ({ id, disposition, writtenOff, trips });

describe('SENT TO — the choices (1 Dec 2026)', () => {
  it('Ready: Trimming (Without Printing) and Dispatched As Base Material; Received: Trimming and Reject', () => {
    expect(SENT_TO_BY_VIEW.ready.map((s) => SENT_TO_LABELS[s])).toEqual(['Trimming (Without Printing)', 'Dispatched As Base Material']);
    expect(SENT_TO_BY_VIEW.returned.map((s) => SENT_TO_LABELS[s])).toEqual(['Trimming (Without Printing)', 'Reject']);
    expect(REJECTION_REASONS.map((r) => REJECTION_REASON_LABELS[r])).toEqual(['Crack Slab', 'Bend Slab', 'Others']);
  });

  it('a choice is allowed only from its own list', () => {
    expect(sentToAllowed('ready', 'TRIMMING')).toBe(true);
    expect(sentToAllowed('ready', 'BASE_MATERIAL')).toBe(true);
    expect(sentToAllowed('ready', 'REJECTED')).toBe(false);
    expect(sentToAllowed('returned', 'TRIMMING')).toBe(true);
    expect(sentToAllowed('returned', 'REJECTED')).toBe(true);
    expect(sentToAllowed('returned', 'BASE_MATERIAL')).toBe(false);
    for (const elsewhere of ['out', 'available', 'rejected', null]) expect(sentToAllowed(elsewhere, 'TRIMMING')).toBe(false);
  });

  it('the date: a plant day, not after today, not before the slab reached the list', () => {
    const window = { today: '2026-12-01', earliest: '2026-11-25' };
    expect(sentToDateError('2026-12-01', window)).toBeNull();
    expect(sentToDateError('2026-11-25', window)).toBeNull();
    expect(sentToDateError('2026-12-02', window)).toMatch(/later than today/);
    expect(sentToDateError('2026-11-24', window)).toMatch(/earlier/);
    expect(sentToDateError('1 Dec', window)).toMatch(/Choose the date/);
  });

  it('Reject needs its reason; the other choices need none', () => {
    const base = { slabId: 's1', slabNo: '9001', date: '2026-12-01' };
    expect(recalibrationSentToSchema.safeParse({ ...base, sentTo: 'REJECTED' }).success).toBe(false);
    expect(recalibrationSentToSchema.safeParse({ ...base, sentTo: 'REJECTED', rejectionReason: 'BEND_SLAB' }).success).toBe(true);
    expect(recalibrationSentToSchema.safeParse({ ...base, sentTo: 'TRIMMING' }).success).toBe(true);
    expect(recalibrationSentToSchema.safeParse({ ...base, sentTo: 'DISPATCH' }).success).toBe(false);
  });
});

describe('the Recalibration board after SENT TO', () => {
  const before: BoardSlab[] = [
    slab('ready', 'RECALIBRATION', [trip(1)]),
    slab('back', 'RECALIBRATION', [trip(1, '2026-11-20', '2026-11-25')]),
  ];
  const after: BoardSlab[] = [
    // Ready → Trimming: its waiting record closed by SENT TO.
    slab('ready', 'TRIMMING', [trip(1, undefined, undefined, undefined, 'TRIMMING')]),
    // Received → Reject.
    slab('back', 'REJECTED', [trip(1, '2026-11-20', '2026-11-25', undefined, 'REJECTED')]),
  ];

  it('Ready → Trimming leaves Ready and reads Moved to Trimming; Received → Reject is a Rejected Slab', () => {
    expect(currentPositionOf(before[0]!)).toBe('ready');
    expect(currentPositionOf(after[0]!)).toBeNull();
    expect(statusLabel(after[0]!, 'C')).toBe('Moved to Trimming — Grade C');
    expect(stageOf(after[1]!)).toBe('REJECTED');
    expect(currentPositionOf(after[1]!)).toBe('rejected');
    expect(statusLabel(after[1]!, 'C')).toBe('Rejected Slab');
  });

  it('the cards move as asked; the Overall Status history stays as it was', () => {
    const k0 = boardKpis(before);
    const k1 = boardKpis(after);
    expect([k0.ready, k0.returned, k0.available, k0.rejected]).toEqual([1, 1, 1, 0]);
    // Rejected leaves Received (2 Dec 2026, change 5): each slab in one Current card.
    expect([k1.ready, k1.returned, k1.available, k1.rejected]).toEqual([0, 0, 0, 1]);
    expect([k1.recalibrated, k1.sent, k1.received, k1.pending]).toEqual([k0.recalibrated, k0.sent, k0.received, k0.pending]);
    expect(boardRows(after, 'rejected')).toEqual([{ slabId: 'back', attemptNumber: 1 }]);
    expect(CURRENT_VIEWS[CURRENT_VIEWS.length - 1]).toBe('rejected');
  });

  it('a receipt the slab left on through SENT TO is never Received or Available again — whatever happens to the slab later', () => {
    // Received → Trimming, then the QC after trimming sent it to Stock: its old receipt stays closed.
    const later = slab('stocked', 'STOCK', [trip(1, '2026-11-20', '2026-11-25', undefined, 'TRIMMING')]);
    expect(stageOf(later)).toBe('CLEARED');
    expect(availableTrip(later, later.trips[0]!)).toBe(false);
    // …and back into recalibration from Trimming: a 2nd attempt waits; the 1st receipt is not available.
    const again = slab('again', 'RECALIBRATION', [trip(1, '2026-11-20', '2026-11-25', undefined, 'TRIMMING'), trip(2)]);
    expect(stageOf(again)).toBe('AWAITING_SEND');
    expect(boardKpis([again]).available).toBe(0);
  });

  it('a rejected slab reprinted is back on the line, out of Rejected Slabs, its rejection kept', () => {
    const reprinted = slab('reprinted', null, [trip(1, '2026-11-20', '2026-11-25', '2026-11-28', 'REJECTED')]);
    expect(stageOf(reprinted)).toBe('IN_PRODUCTION');
    expect(currentPositionOf(reprinted)).toBeNull();
    expect(reprinted.trips[0]!.sentTo).toBe('REJECTED');
  });
});

describe('Rejected everywhere else — the Dashboard, Slab Records, Slab Entry', () => {
  it('an eighth place on the Dashboard, right after Trimming, in its own colour', () => {
    expect(PRODUCTION_PLACES.indexOf('REJECTED')).toBe(PRODUCTION_PLACES.indexOf('TRIMMING') + 1);
    expect(PLACE_LABELS.REJECTED).toBe('Rejected');
    expect(placeOf({ status: 'GRADED', currentDisposition: 'REJECTED' })).toBe('REJECTED');
    expect(Object.entries(PLACE_COLORS).filter(([, colour]) => colour === PLACE_COLORS.REJECTED)).toHaveLength(1);
  });

  it('Slab Records: Current Status reads Rejected Slab', () => {
    const rejected = { status: 'GRADED', currentDisposition: 'REJECTED', currentGrade: 'C' };
    expect(currentStatusOf(rejected, [trip(1, '2026-11-20', '2026-11-25', undefined, 'REJECTED')])).toEqual({ label: 'Rejected Slab', tone: 'rejected' });
    expect(slabStatusView('GRADED', 'REJECTED')).toEqual({ label: 'Rejected Slab', tone: 'rejected' });
  });

  it('Slab Entry names the third section', () => {
    expect(SLAB_SECTION_MESSAGES.REJECTED).toBe('This slab is already present in the REJECTED SLABS.');
    const record = { id: 'r', slabNo: '9001', status: 'GRADED', currentDisposition: 'REJECTED', createdAt: d('2026-11-20'), trips: [trip(1, '2026-11-20', '2026-11-25', undefined, 'REJECTED')] };
    expect(sectionOfSlab(record)).toBe('REJECTED');
    expect(sectionOfSlab({ ...record, currentDisposition: 'TRIMMING', trips: [trip(1, '2026-11-20', '2026-11-25', undefined, 'TRIMMING')] })).toBe('TRIMMING');
  });
});

describe('the pages and the save', () => {
  const page = read('src/app/chromia/recalibrations/page.tsx');
  const rejectedTable = read('src/app/chromia/recalibrations/rejected-table.tsx');
  const service = read('src/lib/chromia/server/services/recalibration-sent-to-service.ts');

  it('Sent To is on Ready and Received only; Rejected Slabs opens its own table in Recalibration Records', () => {
    expect(page).toContain('const sentToView = isSentToView(filters.view) ? filters.view : null;');
    expect(page).toMatch(/\) : sentToView \? \(\r?\n\s+<td className=\{`\$\{td\} min-w-\[31rem\]`\}>\r?\n\s+<SentToForm/);
    // Received keeps slabs that have moved on (change 7): SENT TO only for one still waiting.
    // SENT TO only where it applies: Ready, or Received and not reprinted (2 Dec 2026, change 5).
    expect(page).toContain('{sentToView && sentToPositionOf(row.state) !== sentToView ? (');
    expect(page).toMatch(/filters\.view === 'rejected' \? \([\s\S]{0,200}<RejectedSlabsTable rows=\{rows\} canDelete=\{canDelete\} slabEntryHref=\{slabEntryHref\} \/>/);
    // Five cards in one row, three over two on a tablet (22 Dec 2026): the row's own count, laid out in globals.css.
    expect(page).toMatch(/<div className="kpi-grid" data-cols=\{views\.length\}>/);
    expect(read('src/app/globals.css')).toMatch(/\.kpi-grid\[data-cols="5"\] \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\); \}/);
  });

  it('the Rejected Slabs table has the thirteen columns, in order; Current Status always Rejected Slab', () => {
    const head = rejectedTable.slice(rejectedTable.indexOf('<thead'), rejectedTable.indexOf('</thead>'));
    expect([...head.matchAll(/>([^<>]+)<\/th>/g)].map((m) => m[1])).toEqual([
      'Production Date', 'Batch No.', 'Slab No.', 'Base Material / Slab Name', 'File Name / Planned Design', 'Thickness (cm)',
      'Grade', 'Slab Outcome', 'Reason for Recalibration', 'Slab Remarks', 'Current Status', 'Reason for Rejection', 'Action',
    ]);
    expect(rejectedTable).toContain('>Rejected Slab</span>');
    expect(rejectedTable).toMatch(/<SlabActions editHref=\{slabEntryHref\(row\.slabId\)\}[^>]*canDelete=\{canDelete\} \/>/);
  });

  it('a rejected slab opens on Slab Entry, filled in, from every link', () => {
    expect(page).toMatch(/`\$\{APP_ROUTES\.operator\}\?slab=\$\{encodeURIComponent\(slabId\)\}&edit=1&back=/);
    expect(read('src/app/chromia/recalibrations/[slabId]/page.tsx')).toMatch(/if \(stage === 'REJECTED'\) \{\n\s+redirect\(`\$\{APP_ROUTES\.operator\}\?slab=/);
    expect(read('src/app/chromia/operator/page.tsx')).toContain('initial: rejected ? undefined : saved,');
  });

  it('the save: the choice on the trip it closes, the slab claimed as read, base material kept as deleted', () => {
    expect(service).toMatch(/tx\.chromiaRecalibrationCycle\.update\(\{\n\s+where: \{ id: trip\.id \},\n\s+data: \{\n\s+sentTo: input\.sentTo,\n\s+sentToDate: day,/);
    expect(service).toMatch(/await claimSlab\(tx, slab, \{ deletedAt: gone/);
    expect(service).toMatch(/if \(input\.sentTo === 'TRIMMING'\) await openTrimmingRecord\(tx, slab\.id, userId\);/);
    expect(service).toContain('if (!sentToAllowed(position, input.sentTo))');
  });
});
