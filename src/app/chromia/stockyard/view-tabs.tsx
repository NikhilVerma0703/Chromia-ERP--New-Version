'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';

import { STOCKYARD_VIEW_LABELS, type StockyardView } from '@/lib/chromia/stockyard-view';

const VIEWS: StockyardView[] = ['stock', 'sent'];

/**
 * In Stock Records | Sent From Stock, beside the Stockyard heading (24 Dec 2026).
 *
 * Two links drawn as one segmented control: the open one filled in the brand
 * teal, as the open page is in the sidebar. A tap marks its tab at once, with a
 * turning ring until its table has come; the page stays where it is.
 */
export function StockyardViewTabs({ view, hrefs }: { view: StockyardView; hrefs: Record<StockyardView, string> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useOptimistic(view);

  return (
    <nav
      aria-label="Stockyard tables"
      aria-busy={pending}
      className="flex w-full gap-1 rounded-xl bg-[#eef2f5] p-1 shadow-[inset_0_0_0_1px_#e0e6eb] sm:w-auto"
    >
      {VIEWS.map((each) => {
        const active = each === open;
        return (
          <Link
            key={each}
            href={hrefs[each]}
            scroll={false}
            aria-current={active ? 'page' : undefined}
            onNavigate={(event) => {
              event.preventDefault();
              if (active) return;
              startTransition(() => {
                setOpen(each);
                router.push(hrefs[each], { scroll: false });
              });
            }}
            className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold whitespace-nowrap transition-colors sm:flex-none sm:px-4 ${
              active
                ? 'bg-brand-700 text-white shadow-[0_1px_2px_rgba(16,24,40,0.18)]'
                : 'text-[#475467] hover:bg-white hover:text-[#101828]'
            }`}
          >
            {STOCKYARD_VIEW_LABELS[each]}
            {active && pending ? (
              <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
