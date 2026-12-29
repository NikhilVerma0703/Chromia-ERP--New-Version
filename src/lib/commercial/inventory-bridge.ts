// STANDALONE: what Finished Goods asks the Commercial module, answered for an
// app without one. In the main ERP a dispatch also matches a hold placed under
// the order's other numbers, and a slab packed on a packing list is that
// list's; there are no orders, holds or packing lists here, so a PI is the PI
// as typed (the main ERP's own answer when it can read no order) and no list
// holds a slab. The signatures are the main ERP's.
import type { PackedOnListLike } from "@/lib/inventory/grading";

export async function packingListHolding(_slabNumber: number): Promise<PackedOnListLike | null> {
  return null;
}

export async function holdReferencesFor(pi: string | null | undefined): Promise<string[]> {
  const typed = String(pi ?? "").trim();
  return typed ? [typed] : [];
}
