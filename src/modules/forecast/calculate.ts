import { Decimal, sumMoney } from '@/modules/ledger/money';
import { calculateLedger } from '@/modules/ledger/calculate';
import { anchoredDate } from '@/modules/schedules/expand';
import type { OccurrenceRef } from '@/modules/ledger/types';
import type { CardBillRef } from './types';
import type { ForecastInput, ForecastSummary, ForecastItem } from './types';
export function refKey(ref: OccurrenceRef | CardBillRef) {
  return `${ref.source}:${ref.sourceId}:${ref.scheduledOn}`;
}
export function endOfMonth(month: string) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}
export function buildForecast(input: ForecastInput): ForecastSummary {
  const month = input.today.slice(0, 7),
    next = anchoredDate(input.today.slice(0, 7) + '-01', 1, 'month').slice(0, 7),
    end = endOfMonth(month),
    nextEnd = endOfMonth(next);
  const actuals = input.actuals.filter((t) => t.occurredOn <= input.today),
    paid = new Set(actuals.flatMap((t) => (t.occurrence ? [refKey(t.occurrence)] : [])));
  const unique = new Map<string, ForecastItem>();
  for (const item of input.items) {
    const key = refKey(item.ref);
    if (!unique.has(key)) unique.set(key, item);
  }
  const items = Array.from(unique.values())
    .filter((i) => i.state === 'pending' && !paid.has(refKey(i.ref)) && i.dueOn <= nextEnd)
    .toSorted((a, b) => a.dueOn.localeCompare(b.dueOn));
  function expenses(target: string) {
    const actual = calculateLedger([], actuals, input.today, target).expenseKrw;
    const planned = items
      .filter(
        (i) =>
          i.dueOn.startsWith(target) &&
          ['expense', 'subscription', 'debt_payment', 'refund'].includes(i.kind),
      )
      .reduce(
        (sum, i) => sum.plus(new Decimal(i.amount).mul(i.kind === 'refund' ? -1 : 1)),
        new Decimal(0),
      );
    return {
      month: target,
      actualExpenseKrw: actual,
      expectedExpenseKrw: new Decimal(actual).plus(planned).toFixed(0),
    };
  }
  // Cash moves on `cashOn` (a credit card's bill date) when it differs from the due date.
  const cashOn = (i: ForecastItem) => i.cashOn ?? i.dueOn;
  const overdueOutKrw = sumMoney(
    items
      .filter((i) => i.dueOn < input.today && cashOn(i) <= end && i.direction === 'out')
      .map((i) => i.amount),
  );
  const futureIn = sumMoney(
    items
      .filter((i) => cashOn(i) >= input.today && cashOn(i) <= end && i.direction === 'in')
      .map((i) => i.amount),
  );
  const remainingOut = sumMoney(
    items.filter((i) => cashOn(i) <= end && i.direction === 'out').map((i) => i.amount),
  );
  return {
    currentMonth: expenses(month),
    nextMonth: expenses(next),
    monthEndCashKrw: new Decimal(input.currentCashKrw)
      .plus(futureIn)
      .minus(remainingOut)
      .toFixed(0),
    overdueOutKrw,
    items,
  };
}
