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
    expect([true, false, null].map((p) => printingShownOf({ actualDeliveryDate: null, printingCompleted: p }))).toEqual([true, false, null]);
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
    expect(repo).toMatch(/const rows = await prisma\.chromiaOrder\.findMany\(\{ where: PRINTING_WHERE\[view\], orderBy: LATEST_FIRST \}\);/);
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
    expect(read('src/lib/chromia/orders.ts')).toMatch(/printingStatusLabel\(printingShownOf\(row\)\) \?\? '',/);
  });
});
