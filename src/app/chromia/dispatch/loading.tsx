import { PageHeader } from '@/components/chromia/ui';
import { SectionCard } from '@/components/chromia/ui/form';

/**
 * Dispatched, while it loads (19 Nov 2026, the navigation fix).
 *
 * A click on Dispatched in the sidebar used to leave the previous page on
 * screen until the whole of Dispatched had been built on the server, so on a
 * slow connection it looked as if the click had done nothing. With this file
 * Next.js moves to Dispatched at once and shows this until the page is ready;
 * it is also what the sidebar link prefetches, so the move is immediate.
 */
export default function DispatchedLoading() {
  return (
    <div data-loading-skeleton aria-busy="true">
      <div className="mb-6">
        <SectionCard title="Dashboard" variant="board" heading={<PageHeader title="Dispatched" description="Loading dispatched slabs…" />}>
          <div className="kpi-grid animate-pulse" data-cols="3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="border-line surface h-[132px] rounded-xl border" />
            ))}
          </div>
        </SectionCard>
      </div>
      <div className="border-line surface mb-6 h-40 animate-pulse rounded-2xl border" />
      <div className="border-line surface h-72 animate-pulse rounded-2xl border" />
    </div>
  );
}
