import { randomUUID } from 'node:crypto';

import type { Prisma } from '@prisma/client';

import { prisma } from '@/lib/chromia/db';
import { orderStatusOf, referenceKey, type OrderStatus, type OrderView, type PiReference, type PrintingKpi } from '@/lib/chromia/orders';

/** entry_photo rows of an order's Reference Photo carry this model name. */
export const ORDER_PHOTO_MODEL = 'ChromiaOrder';

/** One row of an Orders table, as the page shows it. */
export interface OrderRow {
  id: string;
  /** Its PI (7 Dec 2026, change 2) — null until it is given one. */
  piId: string | null;
  piNumber: string | null;
  /** S.No. within its PI. */
  piSerial: number | null;
  /** Its unit's status — its PI's (Completed only when every order of the PI is delivered), or its own without a PI. */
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
  photoOriginalId: string | null;
  photoEditedId: string | null;
  status: OrderStatus;
  createdAt: Date;
}

/** Every read takes the order's PI number with it. */
const WITH_PI = { pi: { select: { number: true } } } as const;

type Stored = Prisma.ChromiaOrderGetPayload<{ include: typeof WITH_PI }>;

/**
 * The PIs not completed yet: those with at least one order without an Actual
 * Delivery Date (the owner, 7 Dec 2026). Every other PI that has an order is
 * completed.
 */
async function pendingPiIds(): Promise<Set<string>> {
  const rows = await prisma.chromiaOrder.groupBy({ by: ['piId'], where: { piId: { not: null }, actualDeliveryDate: null } });
  return new Set(rows.map((r) => r.piId as string));
}

function toRow(o: Stored, pendingPis: ReadonlySet<string>): OrderRow {
  return {
    id: o.id,
    piId: o.piId,
    piNumber: o.pi?.number ?? null,
    piSerial: o.piSerial,
    unitStatus: o.piId ? (pendingPis.has(o.piId) ? 'PENDING' : 'COMPLETED') : orderStatusOf(o.actualDeliveryDate),
    customerName: o.customerName,
    requestedBy: o.requestedBy,
    designName: o.designName,
    baseMaterialName: o.baseMaterialName,
    printingFileName: o.printingFileName,
    quantity: o.quantity,
    thicknessMm: o.thicknessMm === null ? null : Number(o.thicknessMm),
    finishingType: o.finishingType,
    requestedDeliveryDate: o.requestedDeliveryDate,
    printingCompleted: o.printingCompleted,
    actualDeliveryDate: o.actualDeliveryDate,
    personInCharge: o.personInCharge,
    remarks: o.remarks,
    photoOriginalId: o.photoOriginalId,
    photoEditedId: o.photoEditedId,
    status: orderStatusOf(o.actualDeliveryDate),
    createdAt: o.createdAt,
  };
}

/** The latest first: by when the order was entered. */
const LATEST_FIRST = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

/** The orders a condition names, the latest first, each with its PI and its unit's status. */
async function findRows(where?: Prisma.ChromiaOrderWhereInput): Promise<OrderRow[]> {
  const [rows, pendingPis] = await Promise.all([
    prisma.chromiaOrder.findMany({ where, include: WITH_PI, orderBy: LATEST_FIRST }),
    pendingPiIds(),
  ]);
  return rows.map((row) => toRow(row, pendingPis));
}

/**
 * ORDERS (30 Nov 2026; it was Recent Orders, the latest ten): every order ever
 * entered, the latest first — or, with a design, every order whose Design
 * Name contains it, any case. The same search is the Chromia Operator's
 * Dashboard search.
 */
export async function listOrders({ design = '' }: { design?: string } = {}): Promise<OrderRow[]> {
  return findRows(design ? { designName: { contains: design, mode: 'insensitive' } } : undefined);
}

/**
 * The Dashboard's search (7 Dec 2026: and the PI): every order whose customer
 * name — or, for the Chromia Operator, whose Design Name — or whose PI /
 * Reference Number contains the text, any case. The latest first.
 */
export async function searchOrders(text: string, { by }: { by: 'customer' | 'design' }): Promise<OrderRow[]> {
  const field: Prisma.ChromiaOrderWhereInput =
    by === 'customer' ? { customerName: { contains: text, mode: 'insensitive' } } : { designName: { contains: text, mode: 'insensitive' } };
  return findRows({ OR: [field, { pi: { number: { contains: text, mode: 'insensitive' } } }] });
}

/**
 * The unit conditions (the owner, 7 Dec 2026) as queries — countOrderUnits
 * (orders.ts) in the database. Pending: an order of a PI still pending, or an
 * order with no PI and no Actual Delivery Date. Completed: every other order.
 * Each lists every order of its PIs — a pending PI's delivered designs too.
 */
async function unitWhere(pendingPis?: ReadonlySet<string>): Promise<Record<'pending' | 'completed', Prisma.ChromiaOrderWhereInput>> {
  const pending = [...(pendingPis ?? (await pendingPiIds()))];
  return {
    pending: { OR: [{ piId: null, actualDeliveryDate: null }, { piId: { in: pending } }] },
    completed: { OR: [{ piId: null, actualDeliveryDate: { not: null } }, { piId: { not: null, notIn: pending } }] },
  };
}

/** The orders of the PIs (and PI-less orders) still pending — Total Pending Orders' list. */
export async function listPendingOrders(): Promise<OrderRow[]> {
  return findRows((await unitWhere()).pending);
}

/** The orders of the completed PIs (and PI-less orders delivered) — Total Completed Orders' list, the same condition it counts. */
export async function listCompletedOrders(): Promise<OrderRow[]> {
  return findRows((await unitWhere()).completed);
}

/**
 * The Printing Status KPIs' conditions (2 Dec 2026, change 3) — printingKpiOf
 * (orders.ts) as a query: Printing Completed is a Completed Order or a Pending
 * one marked Yes; Not Printing is everything else. Disjoint, and together
 * every order.
 */
export const PRINTING_WHERE: Record<PrintingKpi, Prisma.ChromiaOrderWhereInput> = {
  printed: { OR: [{ actualDeliveryDate: { not: null } }, { printingCompleted: true }] },
  notPrinted: { actualDeliveryDate: null, OR: [{ printingCompleted: false }, { printingCompleted: null }] },
};

/** A KPI's list: the very rows its card counts, the screen and the Excel alike. */
export async function listOrdersInView(view: OrderView): Promise<OrderRow[]> {
  if (view === 'pending') return listPendingOrders();
  if (view === 'completed') return listCompletedOrders();
  return findRows(PRINTING_WHERE[view]);
}

/**
 * The four Dashboard KPIs.
 *
 * Total Completed and Total Pending Orders count UNITS (the owner, 7 Dec
 * 2026): each PI / Reference Number of a customer once, however many designs
 * it holds — Completed only when every one of them has its Actual Delivery
 * Date — and an order with no PI yet on its own. Together, every unit.
 * `completedOrders` / `pendingOrders` say how many orders (designs) that is.
 *
 * Total Printing Completed and Total Not Printing count SLABS — the Quantity
 * of Slabs of their orders (2 Dec 2026), with how many orders that is.
 */
export async function countOrders(): Promise<{
  completed: number;
  pending: number;
  completedOrders: number;
  pendingOrders: number;
  /** Of the units, the orders with no PI yet — each its own unit. */
  completedWithoutPi: number;
  pendingWithoutPi: number;
  printed: number;
  notPrinted: number;
  printedOrders: number;
  notPrintedOrders: number;
}> {
  const slabs = (where: Prisma.ChromiaOrderWhereInput) =>
    prisma.chromiaOrder.aggregate({ where, _sum: { quantity: true }, _count: { _all: true } });
  // One reading of the pending PIs for every count, so the cards always add up.
  const pendingPis = await pendingPiIds();
  const units = await unitWhere(pendingPis);
  const [pis, loneDone, loneWaiting, completedOrders, pendingOrders, printed, notPrinted] = await Promise.all([
    prisma.chromiaOrder.groupBy({ by: ['piId'], where: { piId: { not: null } } }),
    prisma.chromiaOrder.count({ where: { piId: null, actualDeliveryDate: { not: null } } }),
    prisma.chromiaOrder.count({ where: { piId: null, actualDeliveryDate: null } }),
    prisma.chromiaOrder.count({ where: units.completed }),
    prisma.chromiaOrder.count({ where: units.pending }),
    slabs(PRINTING_WHERE.printed),
    slabs(PRINTING_WHERE.notPrinted),
  ]);
  return {
    completed: pis.length - pendingPis.size + loneDone,
    pending: pendingPis.size + loneWaiting,
    completedOrders,
    pendingOrders,
    completedWithoutPi: loneDone,
    pendingWithoutPi: loneWaiting,
    printed: printed._sum.quantity ?? 0,
    notPrinted: notPrinted._sum.quantity ?? 0,
    printedOrders: printed._count._all,
    notPrintedOrders: notPrinted._count._all,
  };
}

export async function loadOrder(id: string): Promise<OrderRow | null> {
  const [order, pendingPis] = await Promise.all([prisma.chromiaOrder.findUnique({ where: { id }, include: WITH_PI }), pendingPiIds()]);
  return order ? toRow(order, pendingPis) : null;
}

/** Each name once, in any case or spacing — as its latest order spells it — in A–Z order. */
function distinctNames(values: readonly (string | null)[]): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    const key = referenceKey(value);
    if (key && !names.has(key)) names.set(key, value!.trim());
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** Customer names already used, for the form's dropdown (7 Dec 2026: one entry per customer). */
export async function loadCustomerNames(): Promise<string[]> {
  const rows = await prisma.chromiaOrder.findMany({ select: { customerName: true }, where: { customerName: { not: '' } }, orderBy: LATEST_FIRST, take: 5000 });
  return distinctNames(rows.map((r) => r.customerName));
}

/** Order Initiated By names already entered (7 Dec 2026), for the form's dropdown — one entry per name. */
export async function loadInitiatorNames(): Promise<string[]> {
  const rows = await prisma.chromiaOrder.findMany({ select: { requestedBy: true }, where: { requestedBy: { not: null } }, orderBy: LATEST_FIRST, take: 5000 });
  return distinctNames(rows.map((r) => r.requestedBy));
}

/**
 * The PI / Reference Numbers already used (7 Dec 2026), for the form's
 * dropdown and its S.No.: those with at least one order. A PI whose orders
 * were all deleted or moved is kept — its numbering goes on if it is entered
 * again — but not offered.
 */
export async function loadPiReferences(): Promise<PiReference[]> {
  const rows = await prisma.chromiaOrderPi.findMany({
    where: { orders: { some: {} } },
    select: { customerName: true, number: true, lastSerial: true },
    orderBy: [{ updatedAt: 'desc' }],
    take: 5000,
  });
  return rows;
}

/**
 * The PI an order is saved under, and its S.No. (7 Dec 2026) — in the save's
 * own transaction. Found by its customer and number in any case or spacing,
 * or created the first time (S.No. 1); otherwise the next S.No. of that PI.
 * One statement does both — insert, or add one to last_serial — and the row
 * stays locked until the save commits, so two orders saved at the same moment
 * under one PI get 1 and 2, never the same number (and chromia_order's
 * unique pi_id + pi_serial would refuse it anyway).
 */
export async function allocatePiSerial(
  tx: Prisma.TransactionClient,
  customerName: string,
  piNumber: string,
): Promise<{ piId: string; piSerial: number }> {
  const [row] = await tx.$queryRaw<{ id: string; last_serial: number }[]>`
    INSERT INTO "chromia_order_pi" ("id", "customer_name", "customer_key", "number", "number_key", "last_serial", "created_at", "updated_at")
    VALUES (${randomUUID()}, ${customerName.trim()}, ${referenceKey(customerName)}, ${piNumber.trim()}, ${referenceKey(piNumber)}, 1, NOW(), NOW())
    ON CONFLICT ("customer_key", "number_key")
    DO UPDATE SET "last_serial" = "chromia_order_pi"."last_serial" + 1, "updated_at" = NOW()
    RETURNING "id", "last_serial"`;
  if (!row) throw new Error('The PI/Reference Number could not be saved. Try again.');
  return { piId: row.id, piSerial: Number(row.last_serial) };
}

/** The customer and number of the PI an order is in now — to know whether a save keeps it there. */
export async function piKeysOf(tx: Prisma.TransactionClient, piId: string | null): Promise<{ customerKey: string; numberKey: string } | null> {
  if (!piId) return null;
  return tx.chromiaOrderPi.findUnique({ where: { id: piId }, select: { customerKey: true, numberKey: true } });
}

/** One saved Reference Photo, bytes and all — only an order's photo. */
export async function loadOrderPhoto(photoId: string) {
  return prisma.entryPhoto.findFirst({
    where: { id: photoId, model: ORDER_PHOTO_MODEL },
    select: { id: true, filename: true, mime: true, data: true },
  });
}
