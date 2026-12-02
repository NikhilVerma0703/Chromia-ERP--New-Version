/**
 * Orders (17 Nov 2026) — the rules of the standalone customer-order record.
 *
 * Nothing here knows about slabs. An order is what a customer asked for and
 * whether it has been delivered; no production count, KPI or report reads it.
 * Kept pure (no Prisma, no React) so the page, the server action and the tests
 * share one reading of every field.
 */
import { z } from 'zod';

import { isPlantDayKey, plantDayStart, toPlantDateInput } from './plant-time';
import { toMillimetres, type ThicknessUnit } from './trimming';

/** The dropdown value that opens a typed entry. */
export const ORDER_OTHERS = 'OTHERS';

/** Thickness of Slabs — the three usual ones, in millimetres, then Others. */
export const ORDER_THICKNESS_OPTIONS = [
  { value: '30', mm: 30, label: '3 cm (30 mm)' },
  { value: '20', mm: 20, label: '2 cm (20 mm)' },
  { value: '12', mm: 12, label: '1.2 cm (12 mm)' },
] as const;

/** Finishing Type — the three usual ones, then Others (typed). */
export const ORDER_FINISHING_OPTIONS = ['Polishing', 'Leather', 'Honed'] as const;

/** The Dashboard's Pending Orders KPI opens this view. */
export const PENDING_VIEW = 'pending' as const;
/** …and Completed Orders this one (19 Nov 2026). */
export const COMPLETED_VIEW = 'completed' as const;
/** The two Printing Status KPIs (2 Dec 2026, change 3): see printingKpiOf. */
export const PRINTED_VIEW = 'printed' as const;
export const NOT_PRINTED_VIEW = 'notPrinted' as const;
export const ORDER_VIEWS = [PENDING_VIEW, COMPLETED_VIEW, PRINTED_VIEW, NOT_PRINTED_VIEW] as const;
export type OrderView = (typeof ORDER_VIEWS)[number];

export const ORDER_VIEW_LABELS: Record<OrderView, string> = {
  pending: 'Pending Orders',
  completed: 'Completed Orders',
  printed: 'Printing Completed',
  notPrinted: 'Not Printing',
};

/**
 * PRINTING STATUS KPIs (change 3, 2 Dec 2026, the owner). Every order is in
 * exactly ONE of the two:
 *
 *   printed     Total Printing Completed — a Completed Order (it has an Actual
 *               Delivery Date, so it was dispatched: printing done whatever
 *               Printing Completed? says), or a Pending Order already marked
 *               Printing Completed = Yes;
 *   notPrinted  Total Not Printing — every other order: no Actual Delivery
 *               Date, and Printing Completed? is No or not chosen yet.
 *
 * So an order is never counted twice, and printed + notPrinted is every
 * order. Both KPIs count SLABS — the orders' Quantity of Slabs added up
 * (quantityTotal); an order with no quantity is listed but adds none.
 */
export type PrintingKpi = typeof PRINTED_VIEW | typeof NOT_PRINTED_VIEW;

export function printingKpiOf(order: { actualDeliveryDate: Date | string | null | undefined; printingCompleted: boolean | null | undefined }): PrintingKpi {
  return order.actualDeliveryDate || order.printingCompleted === true ? PRINTED_VIEW : NOT_PRINTED_VIEW;
}

/**
 * The Printing Status a table and the Excel SHOW (2 Dec 2026): a Completed
 * Order was dispatched, so its printing is done — "Printing Completed" —
 * whatever was chosen before; otherwise the order's own choice. So a row in
 * the Printing Completed list never reads "NOT Completed". The stored choice,
 * and the form that edits it, are unchanged.
 */
export function printingShownOf(order: { actualDeliveryDate: Date | string | null | undefined; printingCompleted: boolean | null | undefined }): boolean {
  // Unset is No (change 4, 2 Dec 2026): "Printing NOT Completed" until Yes is chosen.
  return order.actualDeliveryDate ? true : order.printingCompleted === true;
}

/** The view a query names, or null. */
export function parseOrderView(value: string | string[] | undefined): OrderView | null {
  const raw = (Array.isArray(value) ? value[0] : value) ?? '';
  return (ORDER_VIEWS as readonly string[]).includes(raw) ? (raw as OrderView) : null;
}

/** "Requested By", renamed for every role (19 Nov 2026). The column is still requested_by. */
export const ORDER_INITIATED_BY_LABEL = 'Order Initiated By';

/** Shown, to the roles that see customers, for an order an operator entered without one. */
export const NO_CUSTOMER_LABEL = 'Customer not entered';

/**
 * The Chromia Operator never sees an order's Customer Name or Order Initiated
 * By (19 Nov 2026; everywhere in Orders, 30 Nov 2026): the page empties both
 * on every row before drawing it, so neither reaches the operator's browser.
 */
export function hideCustomer<T extends { customerName: string; requestedBy: string | null }>(row: T): T {
  return { ...row, customerName: '', requestedBy: null };
}

/**
 * Quantity of Slabs added up over exactly these rows (the KPI lists' Total
 * row, on screen and in the Excel). An order with no quantity adds nothing.
 */
export function quantityTotal(rows: readonly { quantity: number | null }[]): number {
  return rows.reduce((sum, row) => sum + (row.quantity ?? 0), 0);
}

/**
 * Printing Completed? (21 Nov 2026) — Yes or No on the form, the first field
 * of DELIVERY STATUS since 30 Nov 2026 (it followed the Requested Delivery
 * Date); every role's, the Chromia Operator's included. Stored as true /
 * false, and null for an order where nobody has chosen yet.
 */
export const PRINTING_COMPLETED_OPTIONS = [
  { value: 'YES', label: 'Yes' },
  { value: 'NO', label: 'No' },
] as const;

/**
 * DEFAULT NO (change 4, 2 Dec 2026, the owner): every order is "Printing NOT
 * Completed" until Printing Completed? is set to Yes. The form opens on No for
 * a new order and for any order saved before a choice existed; a save without
 * Yes stores No; and migration 0015 set every existing unset order to No. So
 * the form, the table, the Excel, the KPIs and the database say the same.
 */
export function printingChoiceOf(printingCompleted: boolean | null | undefined): string {
  return printingCompleted === true ? 'YES' : 'NO';
}

/** The Printing Status column's words — never blank: unset reads as No. */
export function printingStatusLabel(printingCompleted: boolean | null | undefined): string {
  return printingCompleted === true ? 'Printing Completed' : 'Printing NOT Completed';
}

/** Their colours (change 4): the whole text green, or the whole text red — the status palette's done / waste. */
export const PRINTING_STATUS_COLORS = { completed: '16A34A', notCompleted: 'DC2626' } as const;

export type OrderStatus = 'PENDING' | 'COMPLETED';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Pending',
  COMPLETED: 'Order Completed',
};

/** Pending until an Actual Delivery Date is entered; then Completed. */
export function orderStatusOf(actualDeliveryDate: Date | string | null | undefined): OrderStatus {
  return actualDeliveryDate ? 'COMPLETED' : 'PENDING';
}

/**
 * S.No. for a table of `count` rows, the latest first: 10, 9, … 1 — so the
 * oldest order shown is 1 and the newest is the highest number.
 */
export function descendingSerials(count: number): number[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => count - i);
}

/** Which dropdown choice a stored thickness is: one of the three, or Others. */
export function thicknessChoiceOf(mm: number | null | undefined): string {
  if (mm === null || mm === undefined) return '';
  return ORDER_THICKNESS_OPTIONS.find((o) => o.mm === mm)?.value ?? ORDER_OTHERS;
}

/** Which dropdown choice a stored finishing type is: one of the three, or Others. */
export function finishingChoiceOf(finishing: string | null | undefined): string {
  if (!finishing) return '';
  return (ORDER_FINISHING_OPTIONS as readonly string[]).includes(finishing) ? finishing : ORDER_OTHERS;
}

/** The text of a search box: trimmed, at most 100 characters, '' for none. */
export function parseOrderSearch(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? '').trim().slice(0, 100);
}

/** The Dashboard's Search Customer Name — a search box like any other. */
export const parseCustomerSearch = parseOrderSearch;

/* ── The form ─────────────────────────────────────────────────────────── */

const optionalText = (max: number, name: string) => z.string().trim().max(max, `${name} is too long`);

const dayField = z
  .string()
  .trim()
  .refine((v) => v === '' || isPlantDayKey(v), 'Enter a valid date');

export const orderFormSchema = z
  .object({
    // Required for the roles that see it — parseOrderForm asks (19 Nov 2026).
    customerName: z.string().trim().max(120, 'Customer name is too long'),
    requestedBy: optionalText(120, ORDER_INITIATED_BY_LABEL),
    designName: optionalText(120, 'Design name'),
    baseMaterialName: optionalText(120, 'Base material name'),
    printingFileName: optionalText(160, 'Printing file name'),
    quantity: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 100000), 'Enter the number of slabs, e.g. 12'),
    thickness: z.string().trim(),
    thicknessOther: z.string().trim(),
    thicknessUnit: z.enum(['cm', 'mm']).catch('cm'),
    finishing: z.string().trim(),
    finishingOther: optionalText(60, 'Finishing type'),
    requestedDeliveryDate: dayField,
    printingCompleted: z.enum(['', 'YES', 'NO'], { message: 'Choose Yes or No' }),
    actualDeliveryDate: dayField,
    personInCharge: optionalText(120, 'Person In-Charge name'),
    remarks: optionalText(1000, 'Remarks'),
  })
  .superRefine((v, ctx) => {
    if (v.thickness === ORDER_OTHERS && toMillimetres(v.thicknessOther, v.thicknessUnit) === null) {
      ctx.addIssue({ code: 'custom', path: ['thicknessOther'], message: 'Enter the thickness, e.g. 1.8' });
    } else if (v.thickness && v.thickness !== ORDER_OTHERS && !ORDER_THICKNESS_OPTIONS.some((o) => o.value === v.thickness)) {
      ctx.addIssue({ code: 'custom', path: ['thickness'], message: 'Choose a thickness from the list' });
    }
    if (v.finishing === ORDER_OTHERS && !v.finishingOther) {
      ctx.addIssue({ code: 'custom', path: ['finishingOther'], message: 'Type the finishing type' });
    } else if (v.finishing && v.finishing !== ORDER_OTHERS && !(ORDER_FINISHING_OPTIONS as readonly string[]).includes(v.finishing)) {
      ctx.addIssue({ code: 'custom', path: ['finishing'], message: 'Choose a finishing type from the list' });
    }
  });

export type OrderFormInput = z.input<typeof orderFormSchema>;

/** What is stored for one order, every empty field as null. */
export interface OrderValues {
  customerName: string;
  requestedBy: string | null;
  designName: string | null;
  baseMaterialName: string | null;
  printingFileName: string | null;
  quantity: number | null;
  thicknessMm: number | null;
  finishingType: string | null;
  requestedDeliveryDate: Date | null;
  printingCompleted: boolean | null;
  actualDeliveryDate: Date | null;
  personInCharge: string | null;
  remarks: string | null;
}

export const ORDER_FORM_FIELDS = [
  'customerName',
  'requestedBy',
  'designName',
  'baseMaterialName',
  'printingFileName',
  'quantity',
  'thickness',
  'thicknessOther',
  'thicknessUnit',
  'finishing',
  'finishingOther',
  'requestedDeliveryDate',
  'printingCompleted',
  'actualDeliveryDate',
  'personInCharge',
  'remarks',
] as const;

/**
 * Read the form. Only the customer's name is required; every other field may
 * be left empty and filled in later. A date is the plant's day it names.
 *
 * `withCustomer: false` is the Chromia Operator's form (19 Nov 2026), which
 * has no Customer Name: the name is then not asked for here, and the action
 * keeps whatever the order already had (an operator's new order has none,
 * until a role that sees customers enters it).
 */
export function parseOrderForm(
  input: Partial<Record<(typeof ORDER_FORM_FIELDS)[number], string>>,
  { withCustomer = true }: { withCustomer?: boolean } = {},
): { ok: true; values: OrderValues } | { ok: false; fieldErrors: Record<string, string[] | undefined> } {
  const parsed = orderFormSchema.safeParse(
    Object.fromEntries(ORDER_FORM_FIELDS.map((key) => [key, input[key] ?? (key === 'thicknessUnit' ? 'cm' : '')])),
  );
  if (!parsed.success) return { ok: false, fieldErrors: parsed.error.flatten().fieldErrors };
  if (withCustomer && parsed.data.customerName === '') return { ok: false, fieldErrors: { customerName: ['Enter the customer name'] } };
  const v = parsed.data;
  const orNull = (s: string) => (s === '' ? null : s);
  const day = (s: string) => (s === '' ? null : plantDayStart(s));
  const thicknessMm =
    v.thickness === ''
      ? null
      : v.thickness === ORDER_OTHERS
        ? toMillimetres(v.thicknessOther, v.thicknessUnit as ThicknessUnit)
        : Number(v.thickness);
  return {
    ok: true,
    values: {
      customerName: v.customerName,
      requestedBy: orNull(v.requestedBy),
      designName: orNull(v.designName),
      baseMaterialName: orNull(v.baseMaterialName),
      printingFileName: orNull(v.printingFileName),
      quantity: v.quantity === '' ? null : Number(v.quantity),
      thicknessMm,
      finishingType: v.finishing === '' ? null : v.finishing === ORDER_OTHERS ? v.finishingOther : v.finishing,
      requestedDeliveryDate: day(v.requestedDeliveryDate),
      // Default No (change 4, 2 Dec 2026): nothing chosen, or cleared, is saved as No.
      printingCompleted: v.printingCompleted === 'YES',
      actualDeliveryDate: day(v.actualDeliveryDate),
      personInCharge: orNull(v.personInCharge),
      remarks: orNull(v.remarks),
    },
  };
}

/**
 * DELIVERY STATUS (30 Nov 2026): Printing Completed? — moved here, first —
 * Actual Delivery Date, Person In-Charge Name and Remarks, with the Reference
 * Photo under them. These are all the Chromia Operator may change on an order;
 * the save keeps every other field as the order has it, whatever the request.
 */
export const ORDER_DELIVERY_FIELDS = ['printingCompleted', 'actualDeliveryDate', 'personInCharge', 'remarks'] as const;

export type DeliveryStatusValues = Pick<OrderValues, (typeof ORDER_DELIVERY_FIELDS)[number]>;

/** Just the Delivery Status of a read form — what an operator's save writes. */
export function deliveryStatusOf(values: OrderValues): DeliveryStatusValues {
  return {
    printingCompleted: values.printingCompleted,
    actualDeliveryDate: values.actualDeliveryDate,
    personInCharge: values.personInCharge,
    remarks: values.remarks,
  };
}

/** A stored date as the form's yyyy-mm-dd, '' for none. */
export const dayInput = (date: Date | null | undefined): string => (date ? toPlantDateInput(date) : '');

/* ── The KPI lists' Excel (19 Nov 2026) ───────────────────────────────── */

/** The columns of a Pending or Completed Orders download — the table's, in its order, without the Action. */
export const ORDER_EXPORT_COLUMNS = [
  'S.No.',
  'Customer Name',
  ORDER_INITIATED_BY_LABEL,
  'Design Name',
  'Base Material Name',
  'Printing File Name',
  'Quantity of Slabs',
  'Thickness of Slabs',
  'Finishing Type',
  'Requested Delivery Date',
  'Printing Status',
  'Actual Delivery Date',
  'Person In-Charge Name',
  'Remarks',
  'Status',
] as const;

export type OrderExportColumn = (typeof ORDER_EXPORT_COLUMNS)[number];

/** The two columns the Chromia Operator's download leaves out (30 Nov 2026). */
const CUSTOMER_COLUMNS: readonly OrderExportColumn[] = ['Customer Name', ORDER_INITIATED_BY_LABEL];

/** A download's columns: all of them, or — the Chromia Operator's — without Customer Name and Order Initiated By. */
export function orderExportColumns({ withCustomer = true }: { withCustomer?: boolean } = {}): OrderExportColumn[] {
  return ORDER_EXPORT_COLUMNS.filter((label) => withCustomer || !CUSTOMER_COLUMNS.includes(label));
}

export interface OrderExportRow {
  customerName: string;
  requestedBy: string | null;
  designName: string | null;
  baseMaterialName: string | null;
  printingFileName: string | null;
  quantity: number | null;
  thicknessMm: number | null;
  finishingType: string | null;
  requestedDeliveryDate: Date | null;
  printingCompleted: boolean | null;
  actualDeliveryDate: Date | null;
  personInCharge: string | null;
  remarks: string | null;
  status: OrderStatus;
}

/**
 * The download's rows: exactly the list shown, in its order and with its
 * S.No. (counting down), then the Total row under Quantity of Slabs.
 * `thickness` and `day` format as the screen does. `withCustomer: false` is
 * the Chromia Operator's download (30 Nov 2026): the columns of
 * orderExportColumns, without Customer Name and Order Initiated By.
 */
export function orderExportMatrix(
  rows: readonly OrderExportRow[],
  format: { thickness: (mm: number) => string; day: (d: Date) => string },
  { withCustomer = true }: { withCustomer?: boolean } = {},
): { body: (string | number)[][]; total: (string | number)[] } {
  const serials = descendingSerials(rows.length);
  const columns = orderExportColumns({ withCustomer });
  const keep = (cells: (string | number)[]) => cells.filter((_, at) => columns.includes(ORDER_EXPORT_COLUMNS[at]!));
  const body = rows.map((row, i) => keep([
    serials[i]!,
    withCustomer ? row.customerName || NO_CUSTOMER_LABEL : '',
    withCustomer ? (row.requestedBy ?? '') : '',
    row.designName ?? '',
    row.baseMaterialName ?? '',
    row.printingFileName ?? '',
    row.quantity ?? '',
    row.thicknessMm === null ? '' : format.thickness(row.thicknessMm),
    row.finishingType ?? '',
    row.requestedDeliveryDate ? format.day(row.requestedDeliveryDate) : '',
    printingStatusLabel(printingShownOf(row)),
    row.actualDeliveryDate ? format.day(row.actualDeliveryDate) : '--',
    row.personInCharge ?? '',
    row.remarks ?? '',
    ORDER_STATUS_LABELS[row.status],
  ]));
  const total: (string | number)[] = columns.map((label) =>
    label === 'S.No.' ? 'Total' : label === 'Quantity of Slabs' ? quantityTotal(rows) : '',
  );
  return { body, total };
}

/** `chromia-pending-orders_2026-11-19.xlsx` — the list and the plant day it was taken. */
export function orderExportFileName(view: OrderView, now: Date = new Date()): string {
  const name = view === 'notPrinted' ? 'not-printed' : view;
  return `chromia-${name}-orders_${toPlantDateInput(now)}.xlsx`;
}
