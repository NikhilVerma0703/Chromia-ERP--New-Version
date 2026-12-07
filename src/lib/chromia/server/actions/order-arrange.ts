'use server';

import { ChromiaAuditAction as AuditAction, Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { APP_ROUTES } from '@/lib/chromia/constants/app';
import { requireActingUser } from '@/lib/chromia/current-user';
import { prisma } from '@/lib/chromia/db';
import { isAppError } from '@/lib/chromia/errors';
import { createLogger } from '@/lib/chromia/logger';
import { arrangeProblems, arrangeRequestSchema, piKeyOf, storedPlace } from '@/lib/chromia/order-arrange';
import { applyArrangement } from '@/lib/chromia/server/repositories/order-repository';
import { chromiaHasFullOrderAccess } from '@/lib/chromia/tier';
import { currentUser } from '@/lib/rbac';

const log = createLogger('orders');

export interface ArrangeState {
  error?: string;
  /** By order id: what stops its place from being saved. */
  problems?: Record<string, string>;
  /** Set once the changes are stored. */
  savedAt?: number;
  /** How many orders took a new place, and how many PIs they are in now. */
  saved?: number;
  pis?: number;
}

/** Room for a few hundred orders in one save on the production database. */
const ARRANGE_TX = { maxWait: 10_000, timeout: 30_000 } as const;

/**
 * Save Arrange Orders (the owner, 7 Dec 2026, change 3): the changed orders'
 * places — Customer Name, PI/Reference Number, S.No. — all together in one
 * transaction (applyArrangement), or none of them. Every other value of an
 * order stays; no order is created or removed. One UPDATE row per order in
 * the audit log, with its place before and after.
 *
 * Every Chromia login but the Chromia Operator (chromiaHasFullOrderAccess) —
 * asked HERE, so a request sent without the screen is refused the same way.
 */
export async function arrangeOrdersAction(_previous: ArrangeState, formData: FormData): Promise<ArrangeState> {
  if (!chromiaHasFullOrderAccess(await currentUser())) {
    return { error: 'The Chromia Operator login cannot arrange orders. Ask the In-Charge or an admin.' };
  }
  let read: unknown;
  try {
    read = JSON.parse(String(formData.get('changes') ?? '[]'));
  } catch {
    read = null;
  }
  const request = arrangeRequestSchema.safeParse(read);
  if (!request.success) return { error: 'The changes could not be read. Reload the page and try again.' };
  if (request.data.length === 0) return { error: 'Nothing to save — no order was changed.' };
  if (new Set(request.data.map((r) => r.id)).size !== request.data.length) return { error: 'An order was sent twice. Reload the page and try again.' };
  const problems = arrangeProblems(request.data);
  if (Object.keys(problems).length) return { problems, error: 'Check the orders marked in red — nothing was saved.' };
  const changes = request.data.map((r) => ({ id: r.id, version: r.version, ...storedPlace(r) }));

  let saved = 0;
  let pis = 0;
  try {
    const user = await requireActingUser();
    const arranged = await prisma.$transaction(async (tx) => {
      const done = await applyArrangement(tx, changes, user.id);
      if (done.length) {
        await tx.chromiaAuditLog.createMany({
          data: done.map((a) => ({
            entity: 'Order',
            entityId: a.id,
            action: AuditAction.UPDATE,
            userId: user.id,
            changes: { arranged: true, designName: a.designName, before: a.before, after: a.after },
          })),
        });
      }
      return done;
    }, ARRANGE_TX);
    saved = arranged.length;
    pis = new Set(arranged.map((a) => (a.after.piNumber ? piKeyOf({ customerName: a.after.customerName, piNumber: a.after.piNumber }) : null)).filter(Boolean)).size;
    log.info({ orders: saved, pis }, 'Orders arranged');
  } catch (error) {
    // A repeat S.No. the checks did not foresee (the unique index refuses it): say so plainly.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return { error: 'Two orders would share one S.No. in a PI — nothing was saved. Reload the page and arrange again.' };
    }
    if (isAppError(error) || error instanceof Error) return { error: error.message };
    throw error;
  }

  revalidatePath(APP_ROUTES.orders);
  revalidatePath(APP_ROUTES.ordersArrange);
  return { savedAt: Date.now(), saved, pis };
}
