'use client';

import { useActionState } from 'react';
import { useSubmitGuard } from '@/components/chromia/ui/submit-guard';

import { SendIcon } from '@/components/chromia/ui/action-icons';
import { rowButton, rowField } from '@/components/chromia/ui/form';
import { sendFromStockAction, type StockyardFormState } from '@/lib/chromia/server/actions/stockyard';
import { STOCK_OUTCOME_LABELS, STOCK_OUTCOMES } from '@/lib/chromia/constants/stock-outcomes';

const INITIAL_STATE: StockyardFormState = {};

/**
 * One row's Stock Outcome — its own form, like the release form it replaced:
 * a form per row cannot pair one row's outcome with another row's date.
 *
 * Exactly three outcomes, Dispatch, Approved and Sample Cutting, and the day
 * it happened. The calendar stops at `today` — today in IST, computed on the
 * server — so 28 October cannot be picked on the 27th; the action refuses a
 * future date again for any request that did not come through the picker.
 * Once sent, the slab is no longer IN_STOCK and the page drops its row.
 *
 * The calendar also starts at `stockedOn`, the plant day the slab went into
 * stock — its Production Date since 2 Dec 2026 — so any past day from then up
 * to today can be picked: a slab produced in February and dispatched long ago
 * is recorded today with its real date. The action refuses an earlier date too.
 */
export function StockOutcomeForm({
  slabId,
  slabNo,
  today,
  stockedOn,
}: {
  slabId: string;
  slabNo: string;
  today: string;
  /** `yyyy-mm-dd` (IST) the slab was stocked, or null when unknown. */
  stockedOn: string | null;
}) {
  const [state, formAction, isPending] = useActionState(sendFromStockAction, INITIAL_STATE);
  // One submission at a time, even on a quick double tap (change 6, 1 Dec 2026).
  const guard = useSubmitGuard(isPending);

  return (
    <form action={formAction} onSubmit={guard} className="ml-auto w-max">
      <input type="hidden" name="slabId" value={slabId} />
      <div className="flex items-center gap-2">
      <select
        aria-label={`Stock outcome for slab ${slabNo}`}
        name="outcome"
        required
        defaultValue=""
        className={`${rowField} w-[9.375rem]`}
      >
        <option value="" disabled>
          Select outcome
        </option>
        {STOCK_OUTCOMES.map((outcome) => (
          <option key={outcome} value={outcome}>
            {STOCK_OUTCOME_LABELS[outcome]}
          </option>
        ))}
      </select>
      <input
        aria-label={`Date for slab ${slabNo}`}
        name="date"
        type="date"
        required
        max={today}
        min={stockedOn ?? undefined}
        defaultValue={today}
        className={`${rowField} row-date`}
      />
      <button
        type="submit"
        disabled={isPending}
        className={rowButton}
      >
        {isPending ? null : <SendIcon />}
        {isPending ? 'Saving…' : 'Send'}
      </button>
      </div>
      {state.error ? (
        <span className="text-status-waste mt-1 block max-w-[24rem] text-right text-xs font-medium whitespace-normal">{state.error}</span>
      ) : null}
    </form>
  );
}
