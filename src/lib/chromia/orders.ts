/**
 * Orders (17 Nov 2026) — the rules of the standalone customer-order record.
 *
 * Nothing here knows about slabs. An order is what a customer asked for and
 * whether it has been delivered; no production count, KPI or report reads it.
 * Kept pure (no Prisma, no React) so the page, the server action and the tests
 * share one reading of every field.
 */
import { z } from 'zod';

import { designKey } from '@/lib/designList/rules';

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
  notPrinted: 'Printing Pending',
};

/**
 * PRINTING STATUS KPIs (change 3, 2 Dec 2026, the owner; named Printing
 * Completed Slabs and Printing Pending Slabs since 24 Dec 2026, before Total
 * Printing Completed and Total Not Printing). Every order is in exactly ONE of
 * the two:
 *
 *   printed     Printing Completed Slabs — a Completed Order (it has an Actual
 *               Delivery Date, so it was dispatched: printing done whatever
 *               Printing Completed? says), or a Pending Order already marked
 *               Printing Completed = Yes;
 *   notPrinted  Printing Pending Slabs — every other order: no Actual Delivery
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

/* ── Customer → PI / Reference Number → one order per design (7 Dec 2026, change 2) ── */

/** The field's name everywhere: the form, the tables, the Excel. */
export const PI_LABEL = 'PI/Reference Number';

/** The group of a customer's orders entered without a PI yet (existing orders, until edited). */
export const NO_PI_LABEL = 'PI/Reference Number not entered';

/**
 * How a customer name or a PI number is found again (7 Dec 2026): trimmed,
 * runs of spaces as one, any case — so "PI-A", "pi-a " and "PI-A" are one PI,
 * and "Customer A" and "customer  a" one customer. The text shown is as it was
 * first entered.
 */
export function referenceKey(text: string | null | undefined): string {
  return (text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * THE UNIT OF THE TWO ORDER KPIs (the owner, 7 Dec 2026): one PI / Reference
 * Number of one customer — however many designs (orders) it holds. An order
 * with no PI yet (every order entered before PIs, until it is given one)
 * counts on its own, so nothing is lost or counted twice while existing
 * orders are given their PIs.
 */
export function orderUnitKey(order: { id: string; piId: string | null }): string {
  return order.piId ? `pi:${order.piId}` : `order:${order.id}`;
}

/**
 * A unit's status: COMPLETED only when EVERY order of it has its Actual
 * Delivery Date; PENDING while even one has none (the owner, 7 Dec 2026).
 */
export function unitStatusOf(orders: readonly { actualDeliveryDate: Date | string | null | undefined }[]): OrderStatus {
  return orders.length > 0 && orders.every((o) => o.actualDeliveryDate) ? 'COMPLETED' : 'PENDING';
}

/**
 * What a unit count is made of, in words (7 Dec 2026): "3 PIs" — or, while
 * orders without a PI yet are counted on their own (every order entered
 * before PIs, until it is given one), "2 PIs + 1 order without a PI".
 */
export function unitsLabel(units: number, withoutPi: number): string {
  const pis = Math.max(0, units - withoutPi);
  const piText = `${pis} ${pis === 1 ? 'PI' : 'PIs'}`;
  if (withoutPi <= 0) return piText;
  const lone = `${withoutPi} ${withoutPi === 1 ? 'order' : 'orders'} without a PI`;
  return pis === 0 ? lone : `${piText} + ${lone}`;
}

/** Total Completed and Total Pending Orders over a set of orders: their units, each counted once. */
export function countOrderUnits(orders: readonly { id: string; piId: string | null; actualDeliveryDate: Date | string | null }[]): {
  completed: number;
  pending: number;
} {
  const units = new Map<string, { actualDeliveryDate: Date | string | null }[]>();
  for (const order of orders) {
    const key = orderUnitKey(order);
    units.set(key, [...(units.get(key) ?? []), order]);
  }
  let completed = 0;
  for (const unit of units.values()) if (unitStatusOf(unit) === 'COMPLETED') completed += 1;
  return { completed, pending: units.size - completed };
}

/** One PI's orders in a grouped table — or, with no PI, a customer's orders entered without one. */
export interface PiGroup<T> {
  key: string;
  piId: string | null;
  piNumber: string | null;
  rows: T[];
}

/** One customer's PIs in a grouped table — one group of every PI, for the Chromia Operator, who sees no customer. */
export interface CustomerGroup<T> {
  key: string;
  customerName: string;
  pis: PiGroup<T>[];
}

/**
 * ORDERS, GROUPED (the owner, 7 Dec 2026): (1) Customer → (i) PI → (a) each
 * design, instead of the customer and PI on every row.
 *
 *   Customers   in the order their latest order was entered, the latest first
 *               (the rows come latest first); a name in any case or spacing
 *               is one customer, shown as its latest order spells it.
 *   PIs         within a customer the same way; its orders entered without a
 *               PI come last, as one group.
 *   Designs     within a PI by S.No. (1, 2, 3 …); without a PI, latest first.
 *
 * `byCustomer: false` is the Chromia Operator's table: no customer level —
 * every PI in one list, by its id (the operator's rows carry no customer).
 * `inOrder`: the designs of a PI as the rows come, not by S.No. — ORDERS'
 * latest completed orders, the latest delivered first (12 Dec 2026).
 */
export function groupOrders<
  T extends { id: string; customerName: string; piId: string | null; piNumber: string | null; piSerial: number | null },
>(rows: readonly T[], { byCustomer = true, inOrder = false }: { byCustomer?: boolean; inOrder?: boolean } = {}): CustomerGroup<T>[] {
  const customers = new Map<string, CustomerGroup<T> & { noPi: PiGroup<T> | null; byPi: Map<string, PiGroup<T>> }>();
  for (const row of rows) {
    const customerKey = byCustomer ? referenceKey(row.customerName) : '';
    let customer = customers.get(customerKey);
    if (!customer) {
      customer = { key: customerKey, customerName: byCustomer ? row.customerName : '', pis: [], noPi: null, byPi: new Map() };
      customers.set(customerKey, customer);
    }
    if (!row.piId) {
      if (!customer.noPi) customer.noPi = { key: `${customerKey}|none`, piId: null, piNumber: null, rows: [] };
      customer.noPi.rows.push(row);
      continue;
    }
    let pi = customer.byPi.get(row.piId);
    if (!pi) {
      pi = { key: row.piId, piId: row.piId, piNumber: row.piNumber, rows: [] };
      customer.byPi.set(row.piId, pi);
      customer.pis.push(pi);
    }
    pi.rows.push(row);
  }
  return [...customers.values()].map(({ key, customerName, pis, noPi }) => ({
    key,
    customerName,
    pis: [...pis.map((pi) => ({ ...pi, rows: inOrder ? pi.rows : [...pi.rows].sort((a, b) => (a.piSerial ?? 0) - (b.piSerial ?? 0)) })), ...(noPi ? [noPi] : [])],
  }));
}

/**
 * The rows of grouped orders, in the order the table shows them — the Excel's
 * order too — in blocks, one per S.No. (the owner's later note, 7 Dec 2026:
 * S.No. numbers the customers, not the designs): a customer's rows, or — the
 * operator's, with no customer level — a PI's.
 */
export function serialBlocks<T extends Parameters<typeof groupOrders>[0][number]>(rows: readonly T[], { byCustomer = true }: { byCustomer?: boolean } = {}): T[][] {
  const groups = groupOrders(rows, { byCustomer });
  return byCustomer ? groups.map((customer) => customer.pis.flatMap((pi) => pi.rows)) : groups.flatMap((customer) => customer.pis.map((pi) => pi.rows));
}

/** How many of the latest completed orders lead ORDERS (the owner, 12 Dec 2026). */
export const LATEST_COMPLETED_COUNT = 5;

/**
 * ORDERS, THE LATEST COMPLETED FIRST (the owner, 12 Dec 2026): the `count`
 * orders most recently delivered — Order Completed, by their Actual Delivery
 * Date, the latest first (on one date, the latest entered first) — lead the
 * table; every other order follows as the rows come (latest entry first).
 * Each order is in exactly one of the two: none twice, none left out. Read
 * from the orders as they are on every page load, so a delivery, a delivery
 * date cleared or a new order moves them at once.
 */
export function latestCompletedFirst<T extends { id: string; actualDeliveryDate: Date | string | null; createdAt: Date | string }>(
  rows: readonly T[],
  count: number = LATEST_COMPLETED_COUNT,
): { latest: T[]; rest: T[] } {
  const time = (day: Date | string) => new Date(day).getTime();
  const latest = rows
    .filter((row) => row.actualDeliveryDate)
    .sort(
      (a, b) =>
        time(b.actualDeliveryDate!) - time(a.actualDeliveryDate!) || time(b.createdAt) - time(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    )
    .slice(0, Math.max(0, count));
  const top = new Set(latest.map((row) => row.id));
  return { latest, rest: rows.filter((row) => !top.has(row.id)) };
}

/** (i), (ii) … for PIs; (a), (b) … for designs (a customer's number is its S.No.). */
export function outlineRoman(n: number): string {
  const numerals: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let left = Math.max(1, Math.floor(n));
  let out = '';
  for (const [value, numeral] of numerals) {
    while (left >= value) {
      out += numeral;
      left -= value;
    }
  }
  return `(${out})`;
}
export function outlineLetter(n: number): string {
  let left = Math.max(1, Math.floor(n));
  let out = '';
  while (left > 0) {
    const r = (left - 1) % 26;
    out = String.fromCharCode(97 + r) + out;
    left = Math.floor((left - 1) / 26);
  }
  return `(${out})`;
}

/** A PI as the Order Entry form knows it: its customer and number, and the S.No. its latest order took. */
export interface PiReference {
  customerName: string;
  number: string;
  lastSerial: number;
}

/**
 * The S.No. the form shows before saving (the save assigns it for good): the
 * order's own while it stays in its PI; otherwise the PI's next — 1 for a
 * PI entered for the first time; none without a PI.
 */
export function serialPreview(
  pis: readonly PiReference[],
  target: { customerName: string; piNumber: string },
  current?: { customerName: string; piNumber: string; piSerial: number | null } | null,
): { serial: number | null; isNew: boolean } {
  const customerKey = referenceKey(target.customerName);
  const numberKey = referenceKey(target.piNumber);
  if (!numberKey) return { serial: null, isNew: false };
  if (current?.piSerial && referenceKey(current.customerName) === customerKey && referenceKey(current.piNumber) === numberKey) {
    return { serial: current.piSerial, isNew: false };
  }
  const known = pis.find((pi) => referenceKey(pi.customerName) === customerKey && referenceKey(pi.number) === numberKey);
  return known ? { serial: known.lastSerial + 1, isNew: false } : { serial: 1, isNew: true };
}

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

/** Shown for the slabs of orders saved without a Design Name. */
export const NO_DESIGN_LABEL = 'Design name not entered';

/** One design of a KPI's list, with its slabs. */
export interface DesignSlabs {
  key: string;
  /** Null: orders with no Design Name. */
  design: string | null;
  slabs: number;
}

/**
 * SLABS BY DESIGN (the owner, 24 Dec 2026): the Quantity of Slabs of these rows
 * added up design by design, whatever PI, customer or finish they are for:
 * Tajvein Leather 5 and Polishing 5 in one PI and Leather 10 in another are
 * Tajvein, 20. It is taken from a KPI list's own rows, so it always adds up to
 * the Total under that table.
 *
 * Design Name is typed freely, so one design is known by the ERP's own fold for
 * design names (designKey: capitals, spaces and signs aside): "Taj Vein" and
 * "TAJVEIN" are one, shown as the first row spells it — the latest order. The
 * most slabs first, then A–Z; orders with no Design Name last, as one.
 */
export function slabsByDesign(rows: readonly { designName: string | null; quantity: number | null }[]): DesignSlabs[] {
  const designs = new Map<string, DesignSlabs>();
  for (const { designName, quantity } of rows) {
    // A name with no A–Z or digit in it folds to nothing: known by its own text.
    const key = designKey(designName) || referenceKey(designName);
    const known = designs.get(key);
    if (known) known.slabs += quantity ?? 0;
    else designs.set(key, { key, design: key ? designName!.trim() : null, slabs: quantity ?? 0 });
  }
  return [...designs.values()].sort(
    (a, b) => Number(a.design === null) - Number(b.design === null) || b.slabs - a.slabs || (a.design ?? '').localeCompare(b.design ?? ''),
  );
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
    // The first field since 7 Dec 2026 (change 2); optional, like every field but the customer.
    piNumber: z.string().trim().max(60, `${PI_LABEL} is too long`),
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
  /** PI / Reference Number as typed (7 Dec 2026) — the save finds or creates the PI, and its S.No. */
  piNumber: string | null;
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
  'piNumber',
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
      // Spaces inside kept as one (referenceKey matches it to a PI in any case).
      piNumber: v.piNumber === '' ? null : v.piNumber.replace(/\s+/g, ' '),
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

/**
 * The columns of a KPI list's download (7 Dec 2026, change 2): the grouped
 * table flattened — S.No., the customer's number as the table gives it, then
 * each row its Customer Name and PI/Reference Number, the table's columns,
 * and the PI's own status (the unit Total Completed / Pending Orders counts).
 */
export const ORDER_EXPORT_COLUMNS = [
  'S.No.',
  'Customer Name',
  PI_LABEL,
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
  'PI Status',
] as const;

export type OrderExportColumn = (typeof ORDER_EXPORT_COLUMNS)[number];

/** The two columns the Chromia Operator's download leaves out (30 Nov 2026). */
const CUSTOMER_COLUMNS: readonly OrderExportColumn[] = ['Customer Name', ORDER_INITIATED_BY_LABEL];

/** A download's columns: all of them, or — the Chromia Operator's — without Customer Name and Order Initiated By. */
export function orderExportColumns({ withCustomer = true }: { withCustomer?: boolean } = {}): OrderExportColumn[] {
  return ORDER_EXPORT_COLUMNS.filter((label) => withCustomer || !CUSTOMER_COLUMNS.includes(label));
}

export interface OrderExportRow {
  id: string;
  piId: string | null;
  piNumber: string | null;
  piSerial: number | null;
  /** The status of the order's unit — its PI's, or its own without a PI. */
  unitStatus: OrderStatus;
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
 * The download's rows: exactly the orders of the list shown, in the grouped
 * table's order (serialBlocks) — customer, PI, design — then the Total row
 * under Quantity of Slabs, its word in the first column. S.No. is the
 * customer's number, on its first row only, as the table shows it once on the
 * customer's row (the owner's later note, 7 Dec 2026). `thickness` and `day`
 * format as the screen does. `withCustomer: false` is the Chromia Operator's
 * download (30 Nov 2026): the columns of orderExportColumns, without Customer
 * Name and Order Initiated By, grouped by PI alone — S.No. numbering the PIs.
 */
export function orderExportMatrix(
  rows: readonly OrderExportRow[],
  format: { thickness: (mm: number) => string; day: (d: Date) => string },
  { withCustomer = true }: { withCustomer?: boolean } = {},
): { body: (string | number)[][]; total: (string | number)[] } {
  const columns = orderExportColumns({ withCustomer });
  const keep = (cells: (string | number)[]) => cells.filter((_, at) => columns.includes(ORDER_EXPORT_COLUMNS[at]!));
  const body = serialBlocks(rows, { byCustomer: withCustomer }).flatMap((block, b) => block.map((row, i) => keep([
    i === 0 ? b + 1 : '',
    withCustomer ? row.customerName || NO_CUSTOMER_LABEL : '',
    row.piNumber ?? '',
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
    row.piId ? ORDER_STATUS_LABELS[row.unitStatus] : '',
  ])));
  const total: (string | number)[] = columns.map((label, at) =>
    at === 0 ? 'Total' : label === 'Quantity of Slabs' ? quantityTotal(rows) : '',
  );
  return { body, total };
}

/** `chromia-pending-orders_2026-11-19.xlsx` — the list and the plant day it was taken. */
export function orderExportFileName(view: OrderView, now: Date = new Date()): string {
  const name = view === 'notPrinted' ? 'not-printed' : view;
  return `chromia-${name}-orders_${toPlantDateInput(now)}.xlsx`;
}
