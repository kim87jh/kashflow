import { Decimal } from '@/modules/ledger/money';
import { anchoredDate } from './expand';
import type { ScheduleRevision } from './types';
const days = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
/**
 * 기존 요금제의 남은 가치 ≈ 기존 금액 × 남은 일수 ÷ 결제 기간 일수 (for reference only;
 * every service prorates differently, so the actual charge is entered by hand).
 */
const amountLike = (v: string | null | undefined) => !!v && /^\d+(\.\d{1,2})?$/.test(v);
export function remainingValue(previous: ScheduleRevision | undefined, changedOn: string) {
  // The form may still be half filled in: no amount, no dates yet.
  if (
    !previous ||
    previous.interval === 'once' ||
    !/^\d+$/.test(previous.amount || '') ||
    !/^\d{4}-\d{2}-\d{2}$/.test(previous.firstOn || '') ||
    !/^\d{4}-\d{2}-\d{2}$/.test(changedOn || '') ||
    changedOn < previous.firstOn
  )
    return null;
  let start = previous.firstOn;
  for (let n = 1; n < 2400; n++) {
    const next = anchoredDate(previous.firstOn, n, previous.interval);
    if (next > changedOn) {
      const total = days(start, next),
        left = days(changedOn, next);
      return {
        start,
        end: next,
        left,
        total,
        value: new Decimal(previous.amount).mul(left).div(total).toFixed(0),
        foreignValue:
          previous.currency && amountLike(previous.foreignAmount)
            ? new Decimal(previous.foreignAmount!).mul(left).div(total).toFixed(2)
            : null,
      };
    }
    start = next;
  }
  return null;
}
