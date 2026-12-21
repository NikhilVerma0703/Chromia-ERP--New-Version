import { PLACE_COLORS, PLACE_LABELS, PRODUCTION_PLACES, type ProductionPlace } from '@/lib/chromia/constants/production-places';

/**
 * Where every produced slab is, as a ring (the Production dashboard, 21 Dec
 * 2026 — the owner's pick, sample H): each of the eight places in its own
 * colour, as long as its share, the total in the middle, and a key under it
 * that names all eight, an empty place included, with its count and share.
 *
 * Drawn for the dashboard's dark board. The colours are the ERP's own
 * (PLACE_COLORS), so Stock is the same blue here as on every other page; the
 * key's swatches carry a faint light ring so the darkest of them (Rejected)
 * still shows against the board.
 *
 * On the wide board the ring stands over its key, in the left-hand column;
 * narrower, where the board stacks, the key sits beside the ring.
 */

const RADIUS = 90;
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

  return (
    <div className="flex flex-col items-center gap-6 md:flex-row md:items-center 2xl:flex-col 2xl:items-stretch">
      <figure className="relative m-0 size-[220px] shrink-0 2xl:mx-auto 2xl:size-[240px]">
        <svg viewBox="0 0 240 240" className="size-full" role="img" aria-label={`Where the ${count.format(total)} produced slabs are now`}>
          <g transform="rotate(-90 120 120)" fill="none" strokeWidth="30">
            <circle cx="120" cy="120" r={RADIUS} stroke="#1e3a44" />
            {arcs.map(({ place, length, start: at }) => (
              <circle
                key={place}
                data-place={place}
                cx="120"
                cy="120"
                r={RADIUS}
                stroke={PLACE_COLORS[place]}
                strokeDasharray={`${length} ${CIRCUMFERENCE}`}
                strokeDashoffset={-at}
              >
                <title>{`${PLACE_LABELS[place]}: ${count.format(counts[place])} slabs (${share(counts[place])})`}</title>
              </circle>
            ))}
          </g>
        </svg>
        <figcaption className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[34px] leading-none font-extrabold tracking-tight text-white tabular-nums">{count.format(total)}</span>
          <span className="mt-1.5 text-[13px] text-[#9fb3bb]">{total === 0 ? 'No slabs produced yet' : 'slabs produced'}</span>
        </figcaption>
      </figure>

      {/* One column under the ring on the wide board; beside it, two columns of four. */}
      <ul className="m-0 w-full min-w-0 list-none p-0 md:flex-1 lg:grid lg:grid-flow-col lg:grid-rows-4 lg:gap-x-10 2xl:block lg:[&>li:nth-child(4)]:border-b-0 2xl:[&>li:nth-child(4)]:border-b">
        {PRODUCTION_PLACES.map((place) => (
          <li key={place} className="flex min-h-[40px] items-center gap-3 border-b border-[#1e3a44] last:border-b-0">
            <span className="inline-block size-2.5 shrink-0 rounded-[3px] ring-1 ring-white/25" style={{ background: PLACE_COLORS[place] }} />
            <span className="flex-1 text-[15px] text-[#e2e8f0]">{PLACE_LABELS[place]}</span>
            <span className="text-[15px] font-bold text-white tabular-nums">{count.format(counts[place])}</span>
            <span className="w-14 text-right text-[13px] text-[#9fb3bb] tabular-nums">{share(counts[place])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
