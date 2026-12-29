// STANDALONE: the production day, for the polishing report's date range — the
// one function Finished Goods takes from the main ERP's daily report.
export const IST_OFFSET_MIN = 330;

/** The 06:00->06:00 IST window for `date` (YYYY-MM-DD), as UTC instants. */
export function reportWindow(date: string) {
  const from = new Date(`${date}T06:00:00.000Z`);
  from.setUTCMinutes(from.getUTCMinutes() - IST_OFFSET_MIN);
  const to = new Date(from);
  to.setUTCDate(to.getUTCDate() + 1);
  return { from, to };
}
