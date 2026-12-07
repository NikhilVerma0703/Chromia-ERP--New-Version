import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  BOARD_VIEW_LABELS,
  BOARD_VIEWS,
  boardKpis,
  boardRows,
  CURRENT_VIEWS,
  currentPositionOf,
  OVERALL_VIEWS,
  boardSlabWhere,
  buildBoardQuery,
  hasBoardFilters,
  parseBoardFilters,
  type BoardSlab,
} from '@/lib/chromia/recalibration-board';
import { statusLabel } from '@/lib/chromia/recalibration-flow';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const d = (day: string) => new Date(`${day}T00:00:00Z`);
const trip = (attemptNumber: number, sent?: string, received?: string, restarted?: string) => ({
  attemptNumber,
  sentDate: sent ? d(sent) : null,
  receivedDate: received ? d(received) : null,
  restartedAt: restarted ? d(restarted) : null,
});

// A small board, one slab at each point of the journey.
const board: BoardSlab[] = [
  { id: 'ready', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1)] },
  { id: 'out1', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-10-01')] },
  { id: 'back1', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-09-20', '2026-10-02')] },
  { id: 'inprod', disposition: null, writtenOff: false, trips: [trip(1, '2026-09-10', '2026-09-20', '2026-09-21')] },
  { id: 'need2', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-09-01', '2026-09-05', '2026-09-06'), trip(2)] },
  { id: 'out2', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-08-01', '2026-08-05', '2026-08-06'), trip(2, '2026-10-10')] },
  { id: 'clearedA', disposition: 'STOCK', writtenOff: false, trips: [trip(1, '2026-08-10', '2026-08-15', '2026-08-16')] },
];

describe('Recalibration Dashboard — the eight KPIs (19 Nov 2026)', () => {
  it('has OVERALL STATUS (four cards) and CURRENT STATUS (five, Rejected Slabs last — 1 Dec 2026), named as asked', () => {
    expect(OVERALL_VIEWS.map((v) => BOARD_VIEW_LABELS[v])).toEqual([
      'Total Recalibrated Slabs',
      'Total Slabs Sent for Recalibration',
      'Total Slabs Received from Recalibration',
      'Total Pending Slabs from Recalibration',
    ]);
    expect(CURRENT_VIEWS.map((v) => BOARD_VIEW_LABELS[v])).toEqual([
      'Ready for Recalibration',
      'Sent for Recalibration',
      'Received from Recalibration',
      'Available Slabs after Recalibration',
      'Rejected Slabs',
    ]);
  });

  it('OVERALL STATUS: Total Recalibrated counts each SLAB once; Sent and Received count every transaction; Pending = Sent − Received (2 Dec 2026, change 5)', () => {
    const kpis = boardKpis(board);
    // Slabs with a recalibration record, each once — need2 and out2 made two attempts each: 7, not 9.
    expect(kpis.recalibrated).toBe(7);
    expect(boardRows(board, 'recalibrated').map((r) => r.slabId)).toEqual(board.map((s) => s.id));
    // sent: out1, back1, inprod, need2#1, out2#1, out2#2, clearedA = 7.
    expect(kpis.sent).toBe(7);
    // received: back1, inprod, need2#1, out2#1, clearedA = 5.
    expect(kpis.received).toBe(5);
    expect(kpis.pending).toBe(2);
    expect(kpis.pending).toBe(kpis.sent - kpis.received);
  });

  it('CURRENT STATUS counts slabs where they are now, each in one card (2 Dec 2026, change 5)', () => {
    const kpis = boardKpis(board);
    // Ready: waiting to be sent, ANY attempt — 'ready' (1st) and 'need2' (Need 2nd Time Recalibration).
    expect(kpis.ready).toBe(2);
    // Sent now: out1 (1st attempt) and out2 (2nd attempt).
    expect(kpis.out).toBe(2);
    // Received: back and QC not done — back1 (not reprinted) and inprod (reprinted, QC awaiting).
    // clearedA (its QC done, in stock) and need2 / out2 (moved on) are NOT in it.
    expect(kpis.returned).toBe(2);
    // Available: received and not reprinted — back1 only.
    expect(kpis.available).toBe(1);
    expect(Object.fromEntries(board.map((s) => [s.id, currentPositionOf(s)]))).toEqual({
      ready: 'ready', out1: 'out', back1: 'returned', inprod: 'returned', need2: 'ready', out2: 'out', clearedA: null,
    });
    // No slab in two of Ready, Sent, Received and Rejected; Available a part of Received.
    const ids = CURRENT_VIEWS.filter((v) => v !== 'available').flatMap((v) => boardRows(board, v).map((r) => r.slabId));
    expect(new Set(ids).size).toBe(ids.length);
    const received = new Set(boardRows(board, 'returned').map((r) => r.slabId));
    expect(boardRows(board, 'available').every((r) => received.has(r.slabId))).toBe(true);
  });

  it('a received slab stays in Received until its QC — then goes where the QC sends it (2 Dec 2026, change 5)', () => {
    const back: BoardSlab = { id: 'x', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-11-01', '2026-11-05')] };
    const reprinted: BoardSlab = { ...back, disposition: null, trips: [trip(1, '2026-11-01', '2026-11-05', '2026-11-06')] };
    const at = (slab: BoardSlab) => [currentPositionOf(slab), boardKpis([slab]).returned, boardKpis([slab]).available, boardKpis([slab]).ready];
    expect(at(back)).toEqual(['returned', 1, 1, 0]);
    // Reprinted: still Received (QC awaiting), out of Available.
    expect(at(reprinted)).toEqual(['returned', 1, 0, 0]);
    // QC done: Grade A / B → Stock, Sample Cutting …, C → Trimming — out of every Recalibration card.
    for (const disposition of ['STOCK', 'SAMPLE_CUTTING', 'TRIMMING']) expect(at({ ...reprinted, disposition })).toEqual([null, 0, 0, 0]);
    // QC done: C → Recalibration again — its 2nd attempt waits: Ready.
    expect(at({ ...reprinted, disposition: 'RECALIBRATION', trips: [...reprinted.trips, trip(2)] })).toEqual(['ready', 0, 0, 1]);
    // Rejected through SENT TO: Rejected Slabs, not Received.
    expect(currentPositionOf({ ...back, disposition: 'REJECTED', trips: [{ ...back.trips[0], sentTo: 'REJECTED' }] })).toBe('rejected');
    // Across all five attempts the same.
    const fifth: BoardSlab = {
      id: 'y', disposition: null, writtenOff: false,
      trips: [1, 2, 3, 4, 5].map((n) => trip(n, `2026-0${n}-01`, `2026-0${n}-05`, `2026-0${n}-06`)),
    };
    expect([currentPositionOf(fifth), boardKpis([fifth]).returned, boardKpis([fifth]).received, boardKpis([fifth]).recalibrated]).toEqual(['returned', 1, 5, 1]);
  });

  it('the owner\'s examples: 11 slabs (5 sent twice) → Total Recalibrated 11, Sent 16; 3 sent, 2 received, 1 reprinted → Available 1', () => {
    const many: BoardSlab[] = [
      ...Array.from({ length: 6 }, (_, i) => ({ id: `once${i}`, disposition: 'STOCK', writtenOff: false, trips: [trip(1, '2026-09-01', '2026-09-05', '2026-09-06')] })),
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `twice${i}`, disposition: 'STOCK', writtenOff: false,
        trips: [trip(1, '2026-09-01', '2026-09-05', '2026-09-06'), trip(2, '2026-09-10', '2026-09-15', '2026-09-16')],
      })),
    ];
    // Slabs once (change 5), sends each.
    expect(boardKpis(many).recalibrated).toBe(11);
    expect(boardKpis(many).sent).toBe(16);
    // The owner's example of 2 Dec: 5 slabs, 4 sent once and 1 sent 5 times = 9 sent.
    const nine: BoardSlab[] = [
      ...Array.from({ length: 4 }, (_, i) => ({ id: `one${i}`, disposition: 'STOCK', writtenOff: false, trips: [trip(1, '2026-09-01', '2026-09-05', '2026-09-06')] })),
      { id: 'five', disposition: 'STOCK', writtenOff: false, trips: [1, 2, 3, 4, 5].map((n) => trip(n, `2026-0${n}-01`, `2026-0${n}-05`, `2026-0${n}-06`)) },
    ];
    expect([boardKpis(nine).recalibrated, boardKpis(nine).sent, boardKpis(nine).received, boardKpis(nine).pending]).toEqual([5, 9, 9, 0]);

    const three: BoardSlab[] = [
      { id: 'still-out', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-11-01')] },
      { id: 'back', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-11-01', '2026-11-05')] },
      { id: 'reprinted', disposition: null, writtenOff: false, trips: [trip(1, '2026-11-01', '2026-11-05', '2026-11-06')] },
    ];
    const k = boardKpis(three);
    // Received keeps the reprinted slab until its QC: 2; Available = 2 − 1 reprinted = 1.
    expect([k.sent, k.received, k.out, k.returned, k.available]).toEqual([3, 2, 1, 2, 1]);
    // Available (21 Nov 2026) = Total Received (2) − already reprinted (1): 'back'.
    expect(boardRows(three, 'available')).toEqual([{ slabId: 'back', attemptNumber: 1 }]);
  });

  it('the owner’s example of 1 Dec 2026 (change 7): 5 received (2 after their 2nd attempt, 3 after their 1st) → Received 5, Available 5; one reprinted → 5 and 4', () => {
    const second = (id: string): BoardSlab => ({
      id, disposition: 'RECALIBRATION', writtenOff: false,
      trips: [trip(1, '2026-11-01', '2026-11-05', '2026-11-06'), trip(2, '2026-11-10', '2026-11-15')],
    });
    const first = (id: string): BoardSlab => ({ id, disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-11-10', '2026-11-15')] });
    const five = [second('s1'), second('s2'), first('f1'), first('f2'), first('f3')];
    expect([boardKpis(five).returned, boardKpis(five).available]).toEqual([5, 5]);
    // Not double-counted across attempts: the two back from their 2nd attempt are one slab each.
    expect(boardRows(five, 'returned').map((r) => [r.slabId, r.attemptNumber])).toEqual([['s1', 2], ['s2', 2], ['f1', 1], ['f2', 1], ['f3', 1]]);
    // f1 reprinted: still in Received (its QC is reached from there), out of Available.
    const after = five.map((s) => (s.id === 'f1' ? { ...s, disposition: null, trips: [trip(1, '2026-11-10', '2026-11-15', '2026-11-16')] } : s));
    expect([boardKpis(after).returned, boardKpis(after).available]).toEqual([5, 4]);
    expect(boardRows(after, 'returned').some((r) => r.slabId === 'f1')).toBe(true);
    expect(boardRows(after, 'available').some((r) => r.slabId === 'f1')).toBe(false);
    // Graded, sent again, back again: still one slab in Received, on its latest receipt.
    const again = after.map((s) => (s.id === 'f1' ? { ...s, disposition: 'RECALIBRATION', trips: [trip(1, '2026-11-10', '2026-11-15', '2026-11-16'), trip(2, '2026-11-20', '2026-11-25')] } : s));
    expect([boardKpis(again).returned, boardKpis(again).available, boardKpis(again).received]).toEqual([5, 5, 8]);
  });

  it('Available counts receipts of EVERY attempt not yet reprinted, and leaves out written-off slabs (21 Nov 2026)', () => {
    const slabs: BoardSlab[] = [
      // A: 1st receipt reprinted, 2nd received and waiting.
      { id: 'A', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-10-01', '2026-10-03', '2026-10-04'), trip(2, '2026-10-10', '2026-10-12')] },
      // B: received once and reprinted.
      { id: 'B', disposition: null, writtenOff: false, trips: [trip(1, '2026-10-01', '2026-10-03', '2026-10-04')] },
      // C: received once, waiting.
      { id: 'C', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-10-01', '2026-10-03')] },
      // D: a 1st receipt never reprinted, on a slab out again (as data may hold).
      { id: 'D', disposition: 'RECALIBRATION', writtenOff: false, trips: [trip(1, '2026-09-01', '2026-09-03'), trip(2, '2026-10-20')] },
      // W: written off — never reprinted, so not available.
      { id: 'W', disposition: 'RECALIBRATION', writtenOff: true, trips: [trip(1, '2026-09-01', '2026-09-03')] },
    ];
    const k = boardKpis(slabs);
    expect(k.received).toBe(6);
    expect(k.available).toBe(3);
    expect(boardRows(slabs, 'available')).toEqual([
      { slabId: 'A', attemptNumber: 2 },
      { slabId: 'C', attemptNumber: 1 },
      { slabId: 'D', attemptNumber: 1 },
    ]);
  });

  it('each card lists exactly what it counts — all eight', () => {
    const kpis = boardKpis(board);
    for (const view of BOARD_VIEWS) expect(boardRows(board, view), view).toHaveLength(kpis[view]);
    expect(boardRows(board, 'pending')).toEqual([
      { slabId: 'out1', attemptNumber: 1 },
      { slabId: 'out2', attemptNumber: 2 },
    ]);
  });

  it('with no card chosen, every slab is one row, on its open or latest trip', () => {
    const rows = boardRows(board, null);
    expect(rows).toHaveLength(board.length);
    expect(rows.find((r) => r.slabId === 'out2')).toEqual({ slabId: 'out2', attemptNumber: 2 });
    expect(rows.find((r) => r.slabId === 'need2')).toEqual({ slabId: 'need2', attemptNumber: 2 });
  });

  it('a slab sent twice is two Sent trips, not a duplicate slab row', () => {
    expect(boardRows(board, 'sent').filter((r) => r.slabId === 'out2')).toEqual([
      { slabId: 'out2', attemptNumber: 2 },
      { slabId: 'out2', attemptNumber: 1 },
    ]);
    expect(boardRows(board, null).filter((r) => r.slabId === 'out2')).toHaveLength(1);
  });
});

describe('Recalibration board — the statuses, derived from the saved dates and QC', () => {
  const label = (id: string, grade?: string) => {
    const slab = board.find((s) => s.id === id)!;
    return statusLabel(slab, grade);
  };
  it('walks the journey in the words asked for', () => {
    expect(label('ready')).toBe('Ready for Recalibration');
    expect(label('out1')).toBe('Sent for 1st Time Recalibration');
    expect(label('back1')).toBe('Received from the 1st Time Recalibration — Reprinting Awaiting');
    expect(label('inprod')).toBe('Received from the 1st Time Recalibration — QC Awaiting');
    expect(label('need2')).toBe('Need 2nd Time Recalibration');
    expect(label('out2')).toBe('Sent for 2nd Time Recalibration');
    expect(label('clearedA', 'A')).toBe('Cleared — Grade A: Stock');
  });
});

describe('Recalibration → Find a Slab', () => {
  it('reads the five fields and the KPI card; the card is not a filter', () => {
    const f = parseBoardFilters({ productionDate: '2026-10-20', batchNo: '13', slabNo: '9001', baseMaterial: 'astral', fileName: 'taj', view: 'sent' });
    expect(f.view).toBe('sent');
    expect(hasBoardFilters(f)).toBe(true);
    expect(hasBoardFilters(parseBoardFilters({ view: 'ready' }))).toBe(false);
    expect(parseBoardFilters({ view: 'nonsense' }).view).toBeNull();
    const where = boardSlabWhere(f);
    expect(where.slabNo).toEqual({ contains: '9001', mode: 'insensitive' });
    expect(where.baseMaterial).toEqual({ name: { contains: 'astral', mode: 'insensitive' } });
    expect(where).toHaveProperty('receivedDate');
  });

  it('keeps the card through a search, and a card click toggles it', () => {
    const f = parseBoardFilters({ batchNo: '13', view: 'sent' });
    expect(new URLSearchParams(buildBoardQuery(f)).get('view')).toBe('sent');
    expect(new URLSearchParams(buildBoardQuery(f, { view: '' })).get('view')).toBeNull();
    expect(new URLSearchParams(buildBoardQuery(f, { page: '2' })).get('page')).toBe('2');
  });
});

describe('Recalibration page and the unified form', () => {
  const page = read('src/app/chromia/recalibrations/page.tsx');
  const form = read('src/app/chromia/recalibrations/[slabId]/slab-form.tsx');
  const action = read('src/lib/chromia/server/actions/recalibration-flow.ts');

  it('is Dashboard, Find a Slab, Recalibration Records — each KPI card a link', () => {
    const titles = [...page.matchAll(/<SectionCard\s+title="([^"]+)"/g)].map((m) => m[1]);
    expect(titles).toEqual(['Dashboard', 'Recalibration Records']);
    expect(page.indexOf('<RecalibrationFindASlab')).toBeGreaterThan(page.indexOf('title="Dashboard"'));
    expect(page.indexOf('title="Recalibration Records"')).toBeGreaterThan(page.indexOf('<RecalibrationFindASlab'));
    // Two sections of four cards, every card a link to its own rows (19 Nov 2026).
    expect(page).toMatch(/\['OVERALL STATUS', [^\n]+, OVERALL_VIEWS\],\n\s+\['CURRENT STATUS', [^\n]+, CURRENT_VIEWS\],/);
    expect(page).toMatch(/views\.map\(\(view\) => \{[\s\S]{0,300}<Link\s+key=\{view\}\s+href=\{cardHref\(view\)\}/);
    expect(page).toMatch(/slabs \? 'Click to View Slabs' : 'Click to view'/);
    expect(page).toMatch(/<div id="records" className="scroll-mt-6">/);
  });

  it('lists the fourteen columns in exactly the order asked for, the Slab No. bold, then Action (28 Oct 2026); Sent To before Action on Ready and Received (1 Dec 2026)', () => {
    const head = page.slice(page.indexOf('<thead'), page.indexOf('</thead>'));
    expect([...head.matchAll(/>([^<>]+)<\/th>/g)].map((m) => m[1])).toEqual([
      'Production Date', 'Batch No.', 'Slab No.', 'Base Material / Slab Name', 'File Name / Planned Design',
      'Thickness (cm)', 'Grade', 'Slab Outcome', 'Reason for Recalibration', 'Slab Remarks',
      'Attempt Number', 'Sent Date', 'Received Date', 'Current Status', 'Sent To', 'Action',
    ]);
    expect(page).toMatch(/\{sentToView \? <th className=\{th\}>Sent To<\/th> : null\}/);
    expect(page).toMatch(/href=\{`\$\{APP_ROUTES\.recalibrations\}\/\$\{row\.slabId\}`\}[\s\S]{0,400}font-bold/);
  });

  it('opens one form with all three parts and one Update Slab button', () => {
    const order = ['title="A. Send and Receive"', 'title="B. Update Slab Details"', 'title="C. QC Report"', "'Update Slab'"];
    const at = order.map((s) => form.indexOf(s));
    expect(at.every((i, n) => i > 0 && (n === 0 || i > at[n - 1]))).toBe(true);
    expect((form.match(/type="submit"/g) ?? []).length).toBe(1);
    expect(form).toMatch(/hint="Leave empty until the slab comes back — save the Sent Date alone"/);
  });

  it('saves only what changed, checks everything first, then writes in the slab’s own order', () => {
    const save = action.slice(action.indexOf('export async function updateRecalibrationSlabAction('));
    const checked = save.indexOf('if (Object.keys(errors).length) return { fieldErrors: errors };');
    const order = ['await saveTrip(slabId, trip, user.id);', 'await restartProduction(restartInput, user.id);', 'await updateSlabRecord(correction, user.id);', 'await setTripReason(', 'await completeSlabAction({}, qc);'];
    const at = order.map((s) => save.indexOf(s));
    expect(checked).toBeGreaterThan(0);
    expect(at.every((i, n) => i > checked && (n === 0 || i > at[n - 1]))).toBe(true);
    // No slab is created here.
    expect(save).not.toMatch(/chromiaSlab\.create|recordOperatorEntry/);
    // The grade's outcome is the server's to set for A and C.
    expect(save).toMatch(/const disposition = allowed\.length === 1 \? allowed\[0\] : get\('disposition'\);/);
  });
});

describe('Slab Entry QC Report — Reason for Recalibration', () => {
  it('sits directly above Slab Remarks, apart from it, for Grade C', () => {
    const qc = read('src/app/chromia/slabs/new/qc-section.tsx');
    const reason = qc.indexOf('label="Reason for Recalibration"');
    const remarks = qc.indexOf('label="Slab Remarks"');
    expect(reason).toBeGreaterThan(0);
    expect(remarks).toBeGreaterThan(reason);
    expect(qc).toMatch(/\{disposition === Disposition\.RECALIBRATION \? \(\n\s+<FieldGrid>\n\s+<Field clearable\n\s+label="Reason for Recalibration"/);
  });
});
