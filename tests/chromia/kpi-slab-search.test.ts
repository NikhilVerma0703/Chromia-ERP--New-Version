import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { matchesSlabSearch, parseSlabSearch, SLAB_SEARCH_PARAM, searchBySlabNo } from '@/lib/chromia/kpi-slab-search';
import {
  boardKpis,
  boardRows,
  buildBoardQuery,
  CURRENT_VIEWS,
  hasBoardFilters,
  OVERALL_VIEWS,
  parseBoardFilters,
  type BoardSlab,
} from '@/lib/chromia/recalibration-board';
import {
  buildTrimQuery,
  hasTrimFilters,
  parseTrimFilters,
  trimBoardKpis,
  trimBoardRows,
  TRIM_CURRENT_VIEWS,
  TRIM_OVERALL_VIEWS,
  type TrimBoardRecord,
} from '@/lib/chromia/trimming-board';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const d = (day: string) => new Date(`${day}T00:00:00Z`);

describe('Search by Slab Number — the rule (30 Nov 2026)', () => {
  it('a full or partial number, capitals or not; an empty search matches every slab', () => {
    expect(matchesSlabSearch('14521', '14521')).toBe(true);
    expect(matchesSlabSearch('14521', '452')).toBe(true);
    expect(matchesSlabSearch('14567-A', '567-a')).toBe(true);
    expect(matchesSlabSearch('14521', '14522')).toBe(false);
    expect(matchesSlabSearch('14521', '  ')).toBe(true);
    expect(matchesSlabSearch(null, '1')).toBe(false);
  });

  it('reads the first value, trimmed, at most 80 characters', () => {
    expect(parseSlabSearch('  145 ')).toBe('145');
    expect(parseSlabSearch(['77', '88'])).toBe('77');
    expect(parseSlabSearch(undefined)).toBe('');
    expect(parseSlabSearch('9'.repeat(200))).toHaveLength(80);
  });

  it('only ever narrows the rows it is given, in their order', () => {
    const rows = [{ no: 'A-12' }, { no: 'B-120' }, { no: 'C-9' }];
    expect(searchBySlabNo(rows, (r) => r.no, '12')).toEqual([{ no: 'A-12' }, { no: 'B-120' }]);
    expect(searchBySlabNo(rows, (r) => r.no, '')).toEqual(rows);
    expect(searchBySlabNo(rows, (r) => r.no, 'zz')).toEqual([]);
  });
});

describe('the search belongs to the four Current Status cards of each Dashboard', () => {
  it('Recalibration: kept with a Current card, dropped with an Overall card or none', () => {
    for (const view of CURRENT_VIEWS) expect(parseBoardFilters({ view, slabSearch: ' 9001 ' }).slabSearch).toBe('9001');
    for (const view of OVERALL_VIEWS) expect(parseBoardFilters({ view, slabSearch: '9001' }).slabSearch).toBe('');
    expect(parseBoardFilters({ slabSearch: '9001' }).slabSearch).toBe('');
  });

  it('Trimming: kept with a Current card, dropped with an Overall card or none', () => {
    for (const view of TRIM_CURRENT_VIEWS) expect(parseTrimFilters({ view, slabSearch: ' 9001 ' }).slabSearch).toBe('9001');
    for (const view of TRIM_OVERALL_VIEWS) expect(parseTrimFilters({ view, slabSearch: '9001' }).slabSearch).toBe('');
    expect(parseTrimFilters({ slabSearch: '9001' }).slabSearch).toBe('');
  });

  it('rides in the URL beside the card, can be cleared alone, and is not a Find a Slab filter', () => {
    const recal = parseBoardFilters({ batchNo: '13', view: 'returned', slabSearch: '45' });
    expect(new URLSearchParams(buildBoardQuery(recal)).get(SLAB_SEARCH_PARAM)).toBe('45');
    expect(buildBoardQuery(recal, { slabSearch: '' })).toBe('batchNo=13&view=returned');
    expect(hasBoardFilters(parseBoardFilters({ view: 'returned', slabSearch: '45' }))).toBe(false);

    const trim = parseTrimFilters({ view: 'returned', slabSearch: '45' });
    expect(buildTrimQuery(trim)).toBe('view=returned&slabSearch=45');
    expect(buildTrimQuery(trim, { slabSearch: '' })).toBe('view=returned');
    expect(hasTrimFilters(trim)).toBe(false);
  });
});

describe('Recalibration — the search stays inside the chosen card', () => {
  const trip = (attemptNumber: number, sent?: string, received?: string, restarted?: string) => ({
    attemptNumber,
    sentDate: sent ? d(sent) : null,
    receivedDate: received ? d(received) : null,
    restartedAt: restarted ? d(restarted) : null,
  });
  const slab = (id: string, slabNo: string, trips: ReturnType<typeof trip>[]): BoardSlab => ({
    id,
    slabNo,
    disposition: 'RECALIBRATION',
    writtenOff: false,
    trips,
  });
  // 108 slabs back from recalibration (Received from Recalibration), and one
  // slab in each other Current card whose number shares the digits searched.
  const returned = Array.from({ length: 108 }, (_, i) => slab(`back-${i}`, String(14500 + i), [trip(1, '2026-11-01', '2026-11-05')]));
  const board: BoardSlab[] = [
    ...returned,
    slab('ready', '914521', [trip(1)]),
    slab('out', '145210', [trip(1, '2026-11-20')]),
  ];
  const slabNoOf = new Map(board.map((s) => [s.id, s.slabNo]));
  const search = (view: (typeof CURRENT_VIEWS)[number], text: string) =>
    searchBySlabNo(boardRows(board, view), (row) => slabNoOf.get(row.slabId), text);

  it('finds the one slab of the 108 in Received, and none of the other cards’ slabs', () => {
    expect(boardRows(board, 'returned')).toHaveLength(108);
    expect(search('returned', '14521').map((r) => r.slabId)).toEqual(['back-21']);
    expect(search('ready', '14521').map((r) => r.slabId)).toEqual(['ready']);
    expect(search('out', '14521').map((r) => r.slabId)).toEqual(['out']);
  });

  it('a partial number lists every match in the card; an empty search the whole card', () => {
    expect(search('returned', '1451')).toHaveLength(10); // 14510 … 14519
    expect(search('returned', '')).toHaveLength(108);
    // Available after Recalibration holds the same receipts — its own rows only.
    expect(search('available', '14521').map((r) => r.slabId)).toEqual(['back-21']);
    expect(search('available', '99999')).toEqual([]);
  });

  it('leaves the eight KPIs as they were', () => {
    const before = boardKpis(board);
    search('returned', '14521');
    expect(boardKpis(board)).toEqual(before);
    expect(before.returned).toBe(108);
  });
});

describe('Trimming — the search stays inside the chosen card', () => {
  const attempt = (attemptNumber: number, sent?: string, received?: string, qc?: string) => ({
    attemptNumber,
    sentDate: sent ? d(sent) : null,
    receivedDate: received ? d(received) : null,
    qcAt: qc ? d(qc) : null,
  });
  const records: TrimBoardRecord[] = [
    ...Array.from({ length: 108 }, (_, i) => ({ id: `back-${i}`, attempts: [attempt(1, '2026-11-01', '2026-11-03')] })),
    { id: 'ready', attempts: [attempt(1)] },
    { id: 'out', attempts: [attempt(1, '2026-11-20')] },
  ];
  const slabNoOf = new Map<string, string>([
    ...records.slice(0, 108).map((r, i) => [r.id, String(20500 + i)] as [string, string]),
    ['ready', '920521'],
    ['out', 'DEMO-20521'],
  ]);
  const search = (view: (typeof TRIM_CURRENT_VIEWS)[number], text: string) =>
    searchBySlabNo(trimBoardRows(records, view), (row) => slabNoOf.get(row.recordId), text);

  it('Received from Trimming with 108 slabs: the slab searched for, and only from that card', () => {
    expect(trimBoardRows(records, 'returned')).toHaveLength(108);
    expect(search('returned', '20521').map((r) => r.recordId)).toEqual(['back-21']);
    // Available after Trimming holds the same receipts — its own rows only.
    expect(search('available', '20521').map((r) => r.recordId)).toEqual(['back-21']);
    expect(search('ready', '20521').map((r) => r.recordId)).toEqual(['ready']);
    expect(search('out', 'demo').map((r) => r.recordId)).toEqual(['out']);
  });

  it('Clear Search (an empty search) shows the whole card; the KPIs are untouched', () => {
    const before = trimBoardKpis(records);
    expect(search('returned', '')).toHaveLength(108);
    expect(trimBoardKpis(records)).toEqual(before);
  });
});

describe('the two pages and the search band', () => {
  const band = read('src/components/chromia/ui/kpi-slab-search.tsx');

  it('the band: Search by Slab Number, narrowed as typed, and Clear Search', () => {
    expect(band).toContain('Search by Slab Number');
    expect(band).toContain('Clear Search');
    expect(band).toMatch(/timer\.current = setTimeout\(\(\) => search\(next\), DEBOUNCE_MS\);/);
    expect(band).toMatch(/router\.replace\(/);
    // Without JavaScript, Enter still searches: a GET form keeping the card and filters.
    expect(band).toMatch(/method="get"/);
    expect(band).toMatch(/<input key=\{name\} type="hidden" name=\{name\} value=\{kept\} \/>/);
  });

  for (const [path, isCurrent, build] of [
    ['src/app/chromia/recalibrations/page.tsx', 'isCurrentView', 'buildBoardQuery'],
    ['src/app/chromia/trimming/page.tsx', 'isTrimCurrentView', 'buildTrimQuery'],
  ] as const) {
    it(`${path}: in a Current Status card's list only, in the Records card, above its one table`, () => {
      const page = read(path);
      expect(page).toContain(`const searchView = ${isCurrent}(filters.view) ? filters.view : null;`);
      expect(page).toMatch(/\{searchView \? \(\n\s+<KpiSlabSearch\n\s+key=\{searchView\}/);
      expect(page.indexOf('<KpiSlabSearch')).toBeGreaterThan(page.indexOf('<div id="records"'));
      expect(page.indexOf('<KpiSlabSearch')).toBeLessThan(page.indexOf('<table'));
      expect(page.match(/<table/g)).toHaveLength(1);
      // Choosing (or closing) a card starts it unsearched; Find a Slab is not remounted by a search.
      expect(page).toMatch(new RegExp(`${build}\\(filters, \\{ view: filters\\.view === view \\? '' : view, slabSearch: '' \\}\\)`));
      expect(page).toContain(`key={${build}(filters, { slabSearch: '' })}`);
    });
  }
});
