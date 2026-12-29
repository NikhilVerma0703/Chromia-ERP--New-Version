import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/chromia/ui';
import { canSeeInventoryModule } from '@/lib/inventory/accessRules';
import { isFinishedGoodsOperator } from '@/lib/inventory/operatorRules';
import { requirePageUser } from '@/lib/pageUser';

import { SlabSearch } from './slab-search';

export const metadata: Metadata = { title: 'Finished Goods' };
export const dynamic = 'force-dynamic';

/**
 * Inventory → Finished Goods for the Chromia Operator (the owner, 29 Dec 2026):
 * the six search boxes and their table, in which only a slab's bay can be
 * changed. Who it is for is lib/inventory/operatorRules, which the API asks too.
 *
 * A login that has the section itself is sent to it, and any other away.
 */
export default async function OperatorFinishedGoodsPage() {
  const user = await requirePageUser();
  if (!isFinishedGoodsOperator(user)) redirect(canSeeInventoryModule(user) ? '/inventory' : '/');

  return (
    <>
      <PageHeader title="Finished Goods" />
      <SlabSearch />
    </>
  );
}
