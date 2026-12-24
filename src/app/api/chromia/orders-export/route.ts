import { type NextRequest } from 'next/server';

import { chromiaGate } from '@/lib/chromia/access';
import { withErrorHandling } from '@/lib/chromia/api';
import type { ExportColumn } from '@/lib/chromia/exports';
import {
  ORDER_EXPORT_COLUMNS,
  ORDER_VIEW_LABELS,
  orderExportColumns,
  orderExportFileName,
  orderExportMatrix,
  parseOrderView,
  PRINTING_STATUS_COLORS,
  printingStatusLabel,
} from '@/lib/chromia/orders';
import { formatPlantDay, toPlantDateInput } from '@/lib/chromia/plant-time';
import { chromiaHasFullOrderAccess } from '@/lib/chromia/tier';
import { formatThickness } from '@/lib/chromia/trimming';
import { writeStyledWorkbook } from '@/lib/chromia/server/exports/sheet';
import { listOrdersInView } from '@/lib/chromia/server/repositories/order-repository';
import { currentUser } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The bands the downloads use, per column. */
const GROUP: Record<(typeof ORDER_EXPORT_COLUMNS)[number], ExportColumn['group']> = {
  'S.No.': 'identity',
  'Customer Name': 'identity',
  'PI/Reference Number': 'identity',
  'Order Initiated By': 'identity',
  'Design Name': 'product',
  'Base Material Name': 'product',
  'Printing File Name': 'product',
  'Quantity of Slabs': 'product',
  'Thickness of Slabs': 'product',
  'Finishing Type': 'product',
  'Requested Delivery Date': 'timing',
  'Printing Status': 'state',
  'Actual Delivery Date': 'timing',
  'Person In-Charge Name': 'state',
  Remarks: 'state',
  Status: 'outcome',
  'PI Status': 'outcome',
};

/**
 * Orders → Pending or Completed Orders, as an Excel workbook (19 Nov 2026):
 * exactly the list the KPI shows (listOrdersInView — the condition it counts),
 * in the grouped table's order — customer, PI/Reference Number, design (7 Dec
 * 2026); S.No. the customer's number, on its first row, as the table shows it
 * — with the PI's status, and the Total of Quantity of Slabs.
 *
 * Every Chromia login's (30 Nov 2026 — the Dashboard is the Chromia
 * Operator's too; it was refused to the operator from 19 Nov). The operator's
 * workbook has no Customer Name and no Order Initiated By — decided here from
 * the signed-in login, whatever the request asks.
 */
export const GET = withErrorHandling(async (request: NextRequest) => {
  const gate = await chromiaGate();
  if (!gate.ok) return new Response(gate.status === 401 ? 'Unauthorized' : 'Forbidden', { status: gate.status });
  const withCustomer = chromiaHasFullOrderAccess(await currentUser());

  const view = parseOrderView(request.nextUrl.searchParams.get('view') ?? undefined);
  if (!view) return new Response('Choose Pending, Completed, Printing Completed or Printing Pending orders', { status: 400 });

  const rows = await listOrdersInView(view);
  const { body, total } = orderExportMatrix(
    rows,
    {
      thickness: formatThickness,
      day: (d) => formatPlantDay(toPlantDateInput(d)),
    },
    { withCustomer },
  );
  const buffer = writeStyledWorkbook({
    sheetName: ORDER_VIEW_LABELS[view],
    columns: orderExportColumns({ withCustomer }).map((label) => ({ label, group: GROUP[label], width: label === 'S.No.' ? 8 : label === 'Remarks' ? 36 : label.length > 14 ? 22 : 16 })),
    rows: body,
    footer: total,
    // The page's colours (2 Dec 2026, change 4): Printing Completed green, Printing NOT Completed red.
    textColors: {
      column: 'Printing Status',
      colors: { [printingStatusLabel(true)]: PRINTING_STATUS_COLORS.completed, [printingStatusLabel(false)]: PRINTING_STATUS_COLORS.notCompleted },
    },
  });

  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${orderExportFileName(view)}"`,
      'Cache-Control': 'no-store',
    },
  });
});
