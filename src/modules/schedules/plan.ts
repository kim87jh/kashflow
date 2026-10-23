import { Decimal } from '@/modules/ledger/money';
import { anchoredDate } from './expand';
import type { ScheduleRevision } from './types';
const days = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
/**
 * 기존 요금제의 남은 가치 ≈ 기존 금액 × 남은 일수 ÷ 결제 기간 일수 (for reference only;
 * every service prorates differently, so the actual charge is entered by hand).
 */
export function remainingValue(previous: ScheduleRevision | undefined, changedOn: string) {
  if (!previous || previous.interval === 'once' || changedOn < previous.firstOn) return null;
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
      };
    }
    start = next;
  }
  return null;
}
