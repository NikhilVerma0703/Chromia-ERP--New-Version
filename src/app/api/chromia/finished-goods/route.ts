import { readBayChange } from '@/lib/inventory/operatorRules';
import { listOperatorSlabs, operatorStockGate, setOperatorBay } from '@/lib/inventory/operatorStock';

export const dynamic = 'force-dynamic';

const refused = (status: number) => Response.json({ error: 'Not authorized' }, { status });

/**
 * GET /api/chromia/finished-goods — the Chromia operator's Finished Goods (the
 * owner, 29 Dec 2026): the slabs that match the six search boxes, out of the
 * operator's own stock, with the table's columns and nothing more. `offset` asks
 * for the rows after those; any other key in the address is not read
 * (lib/inventory/operatorRules).
 */
export async function GET(request: Request) {
  const gate = await operatorStockGate();
  if (gate.status !== 200) return refused(gate.status);
  try {
    return Response.json(await listOperatorSlabs(new URL(request.url).searchParams));
  } catch (e) {
    console.error('Operator finished goods: the list could not be read:', e);
    return Response.json({ error: 'Could not load the slabs' }, { status: 500 });
  }
}

/**
 * POST { slab, bay } — the one change this login may make: a slab's bay, one of
 * the five or null for none. The slab must be in the operator's own stock.
 */
export async function POST(request: Request) {
  const gate = await operatorStockGate();
  if (gate.status !== 200) return refused(gate.status);
  const change = readBayChange(await request.json().catch(() => null));
  if (!change) return Response.json({ error: 'only a slab’s bay can be changed here, to Bay 1 to Bay 5 or no bay' }, { status: 400 });
  // An in-between slab (84a, kept as 84.1): the ERP's bay moves leave those out, whoever asks (finishedSlab assignSlabLocation).
  if (!Number.isInteger(change.slab)) {
    return Response.json({ error: 'a slab with a letter in its number cannot be moved here; the Chromia Incharge can change its bay' }, { status: 400 });
  }
  try {
    const answer = await setOperatorBay(change, gate.user.name ?? gate.user.username ?? null);
    return answer ? Response.json(answer) : Response.json({ error: 'this slab is not in this list' }, { status: 404 });
  } catch (e) {
    console.error('Operator finished goods: the bay could not be saved:', e);
    return Response.json({ error: 'the bay could not be saved' }, { status: 500 });
  }
}
