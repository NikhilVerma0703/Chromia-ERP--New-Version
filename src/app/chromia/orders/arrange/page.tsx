import type { Metadata } from 'next';
import Link from 'next/link';

import { EmptyState, PageHeader } from '@/components/chromia/ui';
import { chromiaHasFullOrderAccess } from '@/lib/chromia/access';
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import type { ArrangeOrder } from '@/lib/chromia/order-arrange';
import { serialBlocks, unitsLabel } from '@/lib/chromia/orders';
import { PLANT_TIME_ZONE } from '@/lib/chromia/plant-time';
import { listOrders, loadCustomerNames, loadPiReferences } from '@/lib/chromia/server/repositories/order-repository';
import { requirePageUser } from '@/lib/pageUser';

import { ArrangeOrders } from './arrange-orders';

export const metadata: Metadata = { title: 'Arrange Orders' };
export const dynamic = 'force-dynamic';

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: PLANT_TIME_ZONE });

const backButton =
  'border-line surface hover:border-line-strong inline-flex h-11 items-center justify-center rounded-lg border px-4 text-sm font-medium transition-colors hover:bg-[var(--surface-muted)]';

/**
 * Arrange Orders (the owner, 7 Dec 2026, change 3) — every order already
 * entered, to put in its Customer → PI/Reference Number → S.No. → design
 * place: one by one, or many selected at once; then saved together (see
 * lib/chromia/order-arrange.ts and arrangeOrdersAction). Opened from ORDERS.
 *
 * Every Chromia login but the Chromia Operator — who moves no order (the
 * action asks the same rule).
 */
export default async function ArrangeOrdersPage() {
  const user = await requirePageUser();
  const back = (
    <Link href={`${APP_ROUTES.orders}#orders`} className={backButton} data-arrange-back="">
      Back to Orders
    </Link>
  );
  if (!chromiaHasFullOrderAccess(user)) {
    return (
      <>
        <PageHeader eyebrow="Orders" title="Arrange Orders" actions={back} />
        <EmptyState>Arranging orders is for the In-Charge and admins — this login updates an order’s Delivery Status only.</EmptyState>
      </>
    );
  }

  const [rows, customerNames, piReferences] = await Promise.all([listOrders(), loadCustomerNames(), loadPiReferences()]);
  // The list starts in ORDERS' own order: customer, PI, S.No.
  const orders: ArrangeOrder[] = serialBlocks(rows)
    .flat()
    .map((row) => ({
      id: row.id,
      version: row.updatedAt.toISOString(),
      customerName: row.customerName,
      piNumber: row.piNumber ?? '',
      piSerial: row.piSerial === null ? '' : String(row.piSerial),
      designName: row.designName,
      quantity: row.quantity,
      requested: row.requestedDeliveryDate ? dateFmt.format(row.requestedDeliveryDate) : '',
      status: row.status,
    }));
  const withoutPi = rows.filter((row) => !row.piId).length;
  const pis = new Set(rows.map((row) => row.piId).filter(Boolean)).size;

  return (
    <>
      <PageHeader
        eyebrow="Orders"
        title="Arrange Orders"
        description={`${rows.length} ${rows.length === 1 ? 'order' : 'orders'} · ${unitsLabel(pis + withoutPi, withoutPi)} — put each in its Customer → PI/Reference Number → S.No., then Save.`}
        actions={back}
      />
      {rows.length === 0 ? (
        <EmptyState>No order has been recorded yet.</EmptyState>
      ) : (
        <ArrangeOrders orders={orders} latestFirst={rows.map((row) => row.id)} customerNames={customerNames} piReferences={piReferences} />
      )}
    </>
  );
}
