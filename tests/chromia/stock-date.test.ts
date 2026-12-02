import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buildReport, REPORT_COLUMNS, type ReportRecord } from '@/lib/chromia/download-reports';
import { toPlantDateInput } from '@/lib/chromia/plant-time';
import { stockedOnDay, stockyardToday } from '@/lib/chromia/constants/stock-outcomes';
import { stockOutcomeSchema } from '@/lib/chromia/validation/stockyard';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SLAB = '3f1d2c4b-5a69-4f78-9e01-23456789abcd';

describe('Stockyard — Stock Outcome on any past date up to today, IST (2 Dec 2026)', () => {
  it('accepts today and any earlier day, refuses tomorrow — judged in IST', () => {
    const today = stockyardToday();
    const tomorrow = toPlantDateInput(new Date(Date.now() + 86_400_000));
    const parse = (date: string) => stockOutcomeSchema.safeParse({ slabId: SLAB, outcome: 'DISPATCH', date });
    expect(parse(today).success).toBe(true);
    expect(parse('2026-02-15').success).toBe(true);
    expect(parse(tomorrow).success).toBe(false);
  });

  it('IST, not the server clock: 20:00 UTC on 1 Dec is already 2 Dec in the plant', () => {
    expect(stockyardToday(new Date('2026-12-01T20:00:00Z'))).toBe('2026-12-02');
    expect(stockyardToday(new Date('2026-12-01T18:00:00Z'))).toBe('2026-12-01');
  });

  it('the calendar runs from the Stock Date (= Production Date) to today', () => {
    const form = read('src/app/chromia/stockyard/stock-outcome-form.tsx');
    expect(form).toMatch(/max=\{today\}\n\s+min=\{stockedOn \?\? undefined\}/);
    // A Production Date stored as UTC midnight is that same plant day.
    expect(stockedOnDay(new Date('2026-02-10T00:00:00Z'))).toBe('2026-02-10');
  });

  it('a date before the Production Date is refused, and says so', () => {
    expect(read('src/lib/chromia/server/services/stockyard-service.ts')).toMatch(/cannot be before slab \$\{slab\.slabNo\}’s Production Date/);
    expect(read('src/lib/chromia/server/services/stockyard-edit-service.ts')).toMatch(/’s Production Date/);
  });
});

describe('Stock Date = Production Date (2 Dec 2026)', () => {
  it('every new stock entry is dated on the slab’s Production Date', () => {
    const disposition = read('src/lib/chromia/server/services/disposition-service.ts');
    expect(disposition).toMatch(/const stockDate = slab\.receivedDate;/);
    // The event and the movement keep the moment they were recorded.
    expect(disposition).toMatch(/occurredAt: recordedAt,\n\s+note: 'Placed in finished stock'/);
    expect(read('src/lib/chromia/server/services/dispatched-alter-service.ts')).toMatch(/stockDate: slab\.receivedDate, locationId, notes: 'Altered from Dispatched'/);
    expect(read('src/lib/chromia/server/services/import-service.ts')).toMatch(/stockDate: row\.receivedDate,\n\s+notes: row\.remark,/);
  });

  it('a corrected Production Date moves the slab’s Stock Dates with it', () => {
    expect(read('src/lib/chromia/server/services/slab-record-service.ts')).toMatch(
      /tx\.chromiaStockEntry\.updateMany\(\{\n\s+where: \{ slabId: record\.id, NOT: \{ stockDate: receivedDate \} \},\n\s+data: \{ stockDate: receivedDate \},/,
    );
  });

  it('existing records are corrected by migration 0014', () => {
    const sql = read('prisma/migrations/0014_stock_date_is_production_date/migration.sql');
    expect(sql).toMatch(/UPDATE "chromia_stock_entry" AS se\nSET "stock_date" = s\."received_date"/);
    expect(sql).toMatch(/AND se\."stock_date" IS DISTINCT FROM s\."received_date";/);
  });

  it('the audit checks it on every stock entry and in the In Stock download', () => {
    const audit = read('src/lib/chromia/server/audit/consistency.ts');
    expect(audit).toMatch(/'Every Stock Date is its slab’s Production Date'/);
    expect(audit).toMatch(/'Downloads In Stock: every Stock Date is the Production Date'/);
  });

  it('the In Stock Excel has a Stock Date column beside the Production Date, read from the stock entry', () => {
    expect(REPORT_COLUMNS.STOCK.slice(0, 2).map((c) => c.label)).toEqual(['Production Date', 'Stock Date']);
    const record: ReportRecord = {
      eventDate: new Date('2026-02-10T00:00:00Z'),
      productionDate: new Date('2026-02-10T00:00:00Z'),
      createdAt: new Date('2026-02-10T00:00:00Z'),
      batchNo: '1300', slabNo: '900009', baseMaterial: 'Astral Mist', design: 'AlmondMist1', thicknessCm: 2, inTime: null,
      grade: 'A', disposition: 'STOCK', currentStatus: 'In Stock', remarks: null,
      stockDate: new Date('2026-02-10T00:00:00Z'),
    };
    const [row] = buildReport('STOCK', [record]).rows;
    expect([row?.[1], row?.[2]]).toEqual(['10 Feb 2026', '10 Feb 2026']);
    expect(read('src/lib/chromia/server/repositories/export-repository.ts')).toMatch(
      /if \(kind === 'STOCK'\) \{\n[^\n]*\n\s+return \{ \.\.\.base, stockDate: slab\.stockEntries\.find\(\(e\) => e\.releasedAt === null\)\?\.stockDate \?\? null \};/,
    );
  });
});
