import type { Tone } from '@/components/chromia/ui';
import { countPill, SectionCard } from '@/components/chromia/ui/form';
import { BOARD_DOT, boardCount, boardEdge, boardTileFace } from '@/components/chromia/ui/kpi-board';
import { NO_DESIGN_LABEL, quantityTotal, slabsByDesign, type DesignSlabs } from '@/lib/chromia/orders';
import { cn } from '@/lib/chromia/utils/cn';

/** How many designs stand open; the rest, those with the fewest slabs, are one click away. */
const SHOWN = 24;

const slabsWord = (n: number) => (n === 1 ? 'slab' : 'slabs');

/** The tiles, as many a row as fit. */
function Tiles({ designs, tone }: { designs: DesignSlabs[]; tone: Tone }) {
  return (
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5 p-0">
      {designs.map(({ key, design, slabs }) => (
        <li key={key} data-design-slabs={slabs} className={cn(boardTileFace, 'flex flex-col justify-between gap-1.5 px-2.5 pt-3 pb-2.5')}>
          <span aria-hidden className={cn(boardEdge, BOARD_DOT[tone])} />
          <span className={cn('text-xs leading-[1.35] font-semibold [overflow-wrap:anywhere]', design ? 'text-[#475467]' : 'text-muted italic')}>
            {design ?? NO_DESIGN_LABEL}
          </span>
          <span className="flex items-baseline gap-1.5">
            <span className={cn('text-[20px] leading-none font-semibold tracking-[-0.02em] tabular-nums', slabs === 0 ? 'text-[#858e9d]' : 'text-[#101828]')}>
              {boardCount(slabs)}
            </span>{' '}
            <span className="text-muted text-xs font-medium">{slabsWord(slabs)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Slabs by Design (the owner, 24 Dec 2026): over the table a KPI opens, a small
 * tile per design with its slabs, in that KPI's colour. Every figure is slabs,
 * never orders or PIs, and all of them come from the table's own rows
 * (slabsByDesign), so they add up to its Total.
 */
export function DesignSlabsPanel({ rows, tone }: { rows: readonly { designName: string | null; quantity: number | null }[]; tone: Tone }) {
  const designs = slabsByDesign(rows);
  const total = quantityTotal(rows);
  const more = designs.slice(SHOWN);
  return (
    <SectionCard
      title="Slabs by Design"
      accent="active"
      actions={
        <span className={countPill} data-design-slabs-total={total}>
          <span className="text-foreground font-semibold tabular-nums">{boardCount(total)}</span> {slabsWord(total)}
        </span>
      }
    >
      {designs.length === 0 ? (
        <p className="text-muted m-0 text-sm">No slabs to show by design yet.</p>
      ) : (
        <>
          <Tiles designs={designs.slice(0, SHOWN)} tone={tone} />
          {more.length > 0 ? (
            <details className="group mt-2.5">
              <summary className="text-brand-600 inline-flex cursor-pointer list-none items-center text-sm font-semibold hover:underline [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Show the other designs</span>
                <span className="hidden group-open:inline">Show fewer designs</span>
              </summary>
              <div className="mt-2.5">
                <Tiles designs={more} tone={tone} />
              </div>
            </details>
          ) : null}
        </>
      )}
    </SectionCard>
  );
}
