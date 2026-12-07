import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  NOT_PRINTED_VIEW,
  ORDER_VIEWS,
  PRINTED_VIEW,
  orderExportFileName,
  parseOrderView,
  printingKpiOf,
  printingShownOf,
  quantityTotal,
} from '@/lib/chromia/orders';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const DELIVERED = new Date('2026-12-01T00:00:00Z');

describe('Orders — Total Printing Completed and Total Not Printing (change 3, 2 Dec 2026)', () => {
  // Every combination of Delivery Status and Printing Completed?.
  const cases: [string, Date | null, boolean | null, 'printed' | 'notPrinted'][] = [
    ['Completed, printing Yes', DELIVERED, true, 'printed'],
    ['Completed, printing No — dispatched, so printed', DELIVERED, false, 'printed'],
    ['Completed, printing not chosen — dispatched, so printed', DELIVERED, null, 'printed'],
    ['Pending, printing Yes', null, true, 'printed'],
    ['Pending, printing No', null, false, 'notPrinted'],
    ['Pending, printing not chosen', null, null, 'notPrinted'],
  ];

  it.each(cases)('%s', (_label, actualDeliveryDate, printingCompleted, kpi) => {
    expect(printingKpiOf({ actualDeliveryDate, printingCompleted })).toBe(kpi);
  });

  it('every order is in exactly one of the two; both count slabs (Quantity), an order with none adds nothing', () => {
    const orders = cases.map(([, actualDeliveryDate, printingCompleted], i) => ({ actualDeliveryDate, printingCompleted, quantity: i === 5 ? null : i + 1 }));
    const printed = orders.filter((o) => printingKpiOf(o) === PRINTED_VIEW);
    const notPrinted = orders.filter((o) => printingKpiOf(o) === NOT_PRINTED_VIEW);
    expect(printed.length + notPrinted.length).toBe(orders.length);
    expect([quantityTotal(printed), quantityTotal(notPrinted)]).toEqual([1 + 2 + 3 + 4, 5]);
    expect(quantityTotal(printed) + quantityTotal(notPrinted)).toBe(quantityTotal(orders));
  });

  it('a Completed Order shows Printing Completed; a pending one shows its own choice', () => {
    expect(printingShownOf({ actualDeliveryDate: DELIVERED, printingCompleted: false })).toBe(true);
    expect(printingShownOf({ actualDeliveryDate: DELIVERED, printingCompleted: null })).toBe(true);
    // Unset is No (2 Dec 2026, change 4): Printing NOT Completed.
    expect([true, false, null].map((p) => printingShownOf({ actualDeliveryDate: null, printingCompleted: p }))).toEqual([true, false, false]);
  });

  it('the two lists are views of the page and the Excel, with their own file names', () => {
    expect(ORDER_VIEWS).toEqual(['pending', 'completed', 'printed', 'notPrinted']);
    expect([parseOrderView('printed'), parseOrderView('notPrinted'), parseOrderView('printing')]).toEqual(['printed', 'notPrinted', null]);
    const day = new Date('2026-12-02T06:00:00Z');
    expect([orderExportFileName('printed', day), orderExportFileName('notPrinted', day)]).toEqual([
      'chromia-printed-orders_2026-12-02.xlsx',
      'chromia-not-printed-orders_2026-12-02.xlsx',
    ]);
  });

  it('the database query is the same rule: disjoint, and together every order', () => {
    const repo = read('src/lib/chromia/server/repositories/order-repository.ts');
    expect(repo).toMatch(/printed: \{ OR: \[\{ actualDeliveryDate: \{ not: null \} \}, \{ printingCompleted: true \}\] \},/);
    expect(repo).toMatch(/notPrinted: \{ actualDeliveryDate: null, OR: \[\{ printingCompleted: false \}, \{ printingCompleted: null \}\] \},/);
    // Each card counts the slabs of exactly its list's rows.
    expect(repo).toMatch(/prisma\.chromiaOrder\.aggregate\(\{ where, _sum: \{ quantity: true \}, _count: \{ _all: true \} \}\)/);
    // Through findRows since 7 Dec 2026 (change 2): the same rows, each with its PI.
    expect(repo).toMatch(/return findRows\(PRINTING_WHERE\[view\]\);/);
    expect(repo).toMatch(/prisma\.chromiaOrder\.findMany\(\{ where, include: WITH_PI, orderBy: LATEST_FIRST \}\)/);
  });

  it('both roles see the four KPIs, clickable, with their slab and order counts; the table and Excel show the same Printing Status', () => {
    const page = read('src/app/chromia/orders/page.tsx');
    expect(page).toMatch(/printed: \{ title: 'Total Printing Completed',/);
    expect(page).toMatch(/notPrinted: \{ title: 'Total Not Printing',/);
    expect(page).toMatch(/\{ordersOf\(kpi === 'printed' \? counts\.printedOrders : counts\.notPrintedOrders\)\}/);
    // No role check around the KPI grid: the operator gets all four.
    const grid = page.slice(page.indexOf('Four KPIs'), page.indexOf('</SectionCard>', page.indexOf('Four KPIs')));
    expect(grid).not.toMatch(/full \?/);
    expect(read('src/app/chromia/orders/orders-table.tsx')).toMatch(/<PrintingStatus printingCompleted=\{printingShownOf\(row\)\} \/>/);
    expect(read('src/lib/chromia/orders.ts')).toMatch(/printingStatusLabel\(printingShownOf\(row\)\),/);
  });
});

describe('Orders — Printing Status: No by default, green or red (change 4, 2 Dec 2026)', () => {
  it('a new order, and one saved before a choice existed, opens on No and is saved as No', () => {
    const form = read('src/app/chromia/orders/order-form.tsx');
    expect(form).toMatch(/printingCompleted: 'NO',/);
    expect(form).toMatch(/defaultValue=\{initial\.printingCompleted \|\| 'NO'\}/);
    expect(form).not.toMatch(/<option value="">Select<\/option>\n\s+\{PRINTING_COMPLETED_OPTIONS/);
    expect(read('src/lib/chromia/orders.ts')).toMatch(/printingCompleted: v\.printingCompleted === 'YES',/);
  });

  it('existing orders: migration 0015 sets every unset one to No and makes No the default', () => {
    const sql = read('prisma/migrations/0015_order_printing_default_no/migration.sql');
    expect(sql).toMatch(/ALTER TABLE "chromia_order" ALTER COLUMN "printing_completed" SET DEFAULT false;/);
    expect(sql).toMatch(/SET "printing_completed" = false,[\s\S]*WHERE "printing_completed" IS NULL;/);
    expect(read('prisma/schema.prisma')).toMatch(/printingCompleted\s+Boolean\?\s+@default\(false\) @map\("printing_completed"\)/);
    expect(read('src/lib/chromia/server/audit/consistency.ts')).toMatch(/'Orders: every order has its Printing Completed\? — No by default'/);
  });

  it('the Excel colours the Printing Status the same way, green and red', () => {
    const route = read('src/app/api/chromia/orders-export/route.ts');
    expect(route).toMatch(/column: 'Printing Status',\n\s+colors: \{ \[printingStatusLabel\(true\)\]: PRINTING_STATUS_COLORS\.completed, \[printingStatusLabel\(false\)\]: PRINTING_STATUS_COLORS\.notCompleted \},/);
    expect(read('src/lib/chromia/server/exports/sheet.ts')).toMatch(/if \(rgb\) cell\.s = \{ \.\.\.cell\.s, font: \{ sz: 10, bold: true, color: \{ rgb \} \} \};/);
  });
});
