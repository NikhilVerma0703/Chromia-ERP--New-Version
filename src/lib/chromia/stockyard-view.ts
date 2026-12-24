/**
 * Stockyard: which of its two tables is open (24 Dec 2026).
 *
 * In Stock Records and Sent From Stock are two tabs beside the page's heading,
 * one shown at a time. The tab is in the address (`?view=sent`) so that what
 * reloads the page from Sent From Stock (its Slab Number search, Clear, and
 * coming back from Edit) lands on it again. Without it, as from the sidebar,
 * the page opens on In Stock Records.
 */
import { APP_ROUTES } from '@/lib/chromia/constants/app';
import type { RawSearchParams } from '@/lib/chromia/simple-filters';

export type StockyardView = 'stock' | 'sent';

export const STOCKYARD_VIEW_LABELS: Record<StockyardView, string> = {
  stock: 'In Stock Records',
  sent: 'Sent From Stock',
};

/** Anything but `sent` is In Stock Records. */
export function parseStockyardView(raw: RawSearchParams): StockyardView {
  const view = Array.isArray(raw.view) ? raw.view[0] : raw.view;
  return view === 'sent' ? 'sent' : 'stock';
}

/** The page on a tab, keeping Find a Slab's filters (buildStockyardQuery) and Sent From Stock's search. */
export function stockyardViewHref(view: StockyardView, filterQuery = '', sentSlabNo = ''): string {
  const params = new URLSearchParams(filterQuery);
  if (sentSlabNo) params.set('sentSlabNo', sentSlabNo);
  if (view === 'sent') params.set('view', 'sent');
  const query = params.toString();
  return query ? `${APP_ROUTES.stockyard}?${query}` : APP_ROUTES.stockyard;
}
