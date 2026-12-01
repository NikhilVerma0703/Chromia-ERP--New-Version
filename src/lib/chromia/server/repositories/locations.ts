import type { ChromiaLocationType } from '@prisma/client';

import { prisma, type ChromiaDb } from '@/lib/chromia/db';

/**
 * The active location of a type — the Stock Rack, the Yard, the External
 * Facility… — remembered for a few minutes (change 6, 1 Dec 2026).
 *
 * Every send, receipt, stock, sample cut, dispatch and write-off asked the
 * database which row is "the" location of its type, one round trip each, for
 * master data that is seeded once and practically never changes. On a hosted
 * database every round trip is felt on Save. The id is now kept in memory for
 * five minutes per server process; a location deactivated or replaced is
 * picked up within that time. A type with no active location is never
 * remembered, so one added later is found at once.
 */
const TTL_MS = 5 * 60_000;
const remembered = new Map<ChromiaLocationType, { id: string; at: number }>();

export async function activeLocationId(type: ChromiaLocationType, db: ChromiaDb = prisma): Promise<string | null> {
  const hit = remembered.get(type);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.id;
  const row = await db.chromiaLocation.findFirst({ where: { type, isActive: true }, select: { id: true } });
  if (row) remembered.set(type, { id: row.id, at: Date.now() });
  else remembered.delete(type);
  return row?.id ?? null;
}

/** Forget every remembered location (tests, and after the master data is edited). */
export function forgetLocations(): void {
  remembered.clear();
}
