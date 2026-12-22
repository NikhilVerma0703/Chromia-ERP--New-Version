import Link from 'next/link';

import { EditIcon, editIconButton } from './action-icons';

/**
 * The Action column's Edit button (28 Oct 2026) — the same button on Slab
 * Records, Stockyard, Approved Slabs and Recalibration, each opening that
 * slab's own edit form. Dispatched is read-only and has none.
 */
export function EditLink({ href, slabNo }: { href: string; slabNo: string }) {
  return (
    <Link
      href={href}
      aria-label={`Edit slab ${slabNo}`}
      title="Edit"
      className={editIconButton}
    >
      <EditIcon />
    </Link>
  );
}
