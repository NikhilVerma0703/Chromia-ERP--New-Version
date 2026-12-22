import { PLACE_COLORS, PLACE_LABELS, PRODUCTION_PLACES, type ProductionPlace } from '@/lib/chromia/constants/production-places';

/**
 * Where every produced slab is, as a ring (the Production dashboard, 22 Dec
 * 2026, Dashboard A): each of the eight places in its own colour, as long as
 * its share, a hair of white between neighbours, the total in the middle, and
 * a key that names all eight, an empty place included, with its count and
 * share. The colours are the ERP's own (PLACE_COLORS), so Stock is the same
 * blue here as on every other page.
 *
 * The key stands beside the ring where the card has the room and under it
 * where it has not (`.prod-ring`, globals.css).
 */

const RADIUS = 87;
const STROKE = 22;
/** The white between two arcs, in the ring's own units. */
const GAP = 2.5;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const count = new Intl.NumberFormat('en-IN');

export function PlaceDonut({ counts }: { counts: Record<ProductionPlace, number> }) {
  const total = PRODUCTION_PLACES.reduce((sum, place) => sum + counts[place], 0);
  const share = (n: number) => (total === 0 ? '0.0%' : `${((n / total) * 100).toFixed(1)}%`);

  let start = 0;
  const arcs = PRODUCTION_PLACES.filter((place) => counts[place] > 0).map((place) => {
    const length = (counts[place] / total) * CIRCUMFERENCE;
    const arc = { place, length, start };
    start += length;
    return arc;
  });

  const gap = arcs.length > 1 ? GAP : 0;

  return (
    <div className="prod-ring">
      <figure className="relative m-0">
        <svg viewBox="0 0 196 196" className="size-full" role="img" aria-label={`Where the ${count.format(total)} produced slabs are now`}>
          <g transform="rotate(-90 98 98)" fill="none" strokeWidth={STROKE}>
            <circle cx="98" cy="98" r={RADIUS} stroke="#f2f4f7" />
            {arcs.map(({ place, length, start: at }) => (
              <circle
                key={place}
                data-place={place}
                cx="98"
                cy="98"
                r={RADIUS}
                stroke={PLACE_COLORS[place]}
                strokeDasharray={`${Math.max(length - gap, 1)} ${CIRCUMFERENCE}`}
                strokeDashoffset={-at}
              >
                <title>{`${PLACE_LABELS[place]}: ${count.format(counts[place])} slabs (${share(counts[place])})`}</title>
              </circle>
            ))}
          </g>
        </svg>
        <figcaption className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[32px] leading-none font-semibold tracking-[-0.02em] text-[#101828] tabular-nums">{count.format(total)}</span>
          <span className="text-muted mt-1.5 text-[12.5px]">{total === 0 ? 'No slabs produced yet' : 'slabs produced'}</span>
        </figcaption>
      </figure>

      <ul className="m-0 list-none p-0">
        {PRODUCTION_PLACES.map((place) => (
          <li key={place} className="flex min-h-[34px] items-center gap-2.5 border-t border-[#eef0f3] py-1 first:border-t-0">
            <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: PLACE_COLORS[place] }} />
            <span className="min-w-0 flex-1 text-[13.5px] text-[#344054]">{PLACE_LABELS[place]}</span>
            <span className="text-[13.5px] font-semibold text-[#101828] tabular-nums">{count.format(counts[place])}</span>
            <span className="text-muted w-12 text-right text-[12.5px] tabular-nums">{share(counts[place])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
