import Link from 'next/link';

import { APP_ROUTES } from '@/lib/chromia/constants/app';

/**
 * A Trimming slab number — the Recalibration table's clickable badge, in the
 * Trimming colour with a scissors icon, opening the slab's Trimming page.
 */
export function TrimmingSlabLink({ id, slabNo }: { id: string; slabNo: string }) {
  return (
    <Link
      href={`${APP_ROUTES.trimming}/${id}`}
      title="Open this slab — trim, send, receive, update and grade it"
      className="inline-flex items-center gap-1.5 rounded-md bg-[#fcebf3] px-[7px] py-0.5 font-mono text-[13px] font-bold whitespace-nowrap text-[#be185d] underline-offset-4 shadow-[inset_0_0_0_1px_rgba(219,39,119,0.28)] transition-colors hover:bg-[#fadcea] hover:underline"
    >
      <svg viewBox="0 0 24 24" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 3a3 3 0 110 6 3 3 0 010-6zm12 12a3 3 0 110 6 3 3 0 010-6zM5.2 5.2l13.6 13.6M18.8 5.2 9.4 14.6" />
      </svg>
      {slabNo}
    </Link>
  );
}
