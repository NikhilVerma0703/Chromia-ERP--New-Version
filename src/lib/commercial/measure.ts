// STANDALONE: the two area sums Finished Goods shows, and nothing else of the
// Commercial module's measure.ts (897 lines), which this app does not have.
// Copied word for word, constants included, so a slab reads the same sq ft and
// sq m here as in the main ERP.
export const CM_PER_IN = 2.54;

const round = (n: number, dp: number): number => { const f = 10 ** dp; return Math.round(n * f) / f; };

/** Inches → whole centimetres. 137 in → 348 cm; 79 in → 201 cm. */
export function inToCm(inches: number): number {
  return Math.round(inches * CM_PER_IN);
}

/** Square metres from centimetre sides, 4 dp. 347 × 201 → 6.9747. */
export function sqmFromCm(lengthCm: number, widthCm: number): number {
  return round(lengthCm * widthCm / 10000, 4);
}

export const NOMINAL_SLAB_LENGTH_IN = 137;
export const NOMINAL_SLAB_WIDTH_IN = 79;
export const NOMINAL_SLAB_SQM = 6.9747;
export const NOMINAL_SLAB_SQFT = 75.076;

/** Square feet for a slab's inches: the nominal slab is its own figure. */
export function sqftFromIn(lengthIn: number, widthIn: number): number {
  if (lengthIn === NOMINAL_SLAB_LENGTH_IN && widthIn === NOMINAL_SLAB_WIDTH_IN) return NOMINAL_SLAB_SQFT;
  return round(lengthIn * widthIn / 144, 2);
}

/** Square metres for the same pair, on the same rule. */
export function sqmFromIn(lengthIn: number, widthIn: number): number {
  if (lengthIn === NOMINAL_SLAB_LENGTH_IN && widthIn === NOMINAL_SLAB_WIDTH_IN) return NOMINAL_SLAB_SQM;
  return sqmFromCm(inToCm(lengthIn), inToCm(widthIn));
}
