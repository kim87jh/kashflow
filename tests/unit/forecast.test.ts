import { it, expect } from 'vitest';
import type { OccurrenceRef } from '@/modules/ledger/types';
import { buildForecast } from '@/modules/forecast/calculate';
import { forecastCase, item } from '../support/forecast-fixtures';
import { tx } from '../support/ledger-fixtures';
it('실제액·예상액·연체 유출·미수령 수입을 분리한다', () => {
  expect(buildForecast(forecastCase())).toMatchObject({
    currentMonth: { actualExpenseKrw: '10000', expectedExpenseKrw: '40000' },
    nextMonth: { expectedExpenseKrw: '40000' },
    monthEndCashKrw: '90000',
    overdueOutKrw: '20000',
  });
});
it('다음 달 조기 납부는 실제 납부월에만 집계한다', () => {
  const input = forecastCase(),
    paid = item('2026-11-01', '40000');
  input.actuals.push(tx({ amount: '40000', occurrence: paid.ref as OccurrenceRef }));
  expect(buildForecast(input)).toMatchObject({
    currentMonth: { actualExpenseKrw: '50000', expectedExpenseKrw: '80000' },
    nextMonth: { expectedExpenseKrw: '0' },
  });
});
it('같은 회차 중복과 paid/skipped를 다시 더하지 않는다', () => {
  const input = forecastCase();
  input.items.push(
    item('2026-10-31', '30000'),
    { ...item('2026-10-28', '9999'), state: 'skipped' },
    { ...item('2026-10-29', '9999'), state: 'paid' },
  );
  expect(buildForecast(input).currentMonth.expectedExpenseKrw).toBe('40000');
});
it('내부 이체·투자 자금 이동은 지출과 현금 전망을 각각 반영한다', () => {
  const result = buildForecast(
    forecastCase({
      items: [
        item('2026-10-25', '10000', 'neutral', 'transfer'),
        item('2026-10-26', '20000', 'out', 'investment_in'),
        item('2026-10-27', '5000', 'in', 'investment_out'),
      ],
    }),
  );
  expect(result.currentMonth.expectedExpenseKrw).toBe('10000');
  expect(result.monthEndCashKrw).toBe('75000');
});
it('실제·예정 환불을 순지출에서 차감한다', () => {
  const input = forecastCase({
    actuals: [tx(), tx({ kind: 'refund', amount: '2000' })],
    items: [item('2026-10-25', '5000', 'in', 'refund')],
  });
  expect(buildForecast(input)).toMatchObject({
    currentMonth: { actualExpenseKrw: '8000', expectedExpenseKrw: '3000' },
    monthEndCashKrw: '95000',
  });
});
it('연말·다음 달 경계와 미래 실제 거래 제외를 처리한다', () => {
  const result = buildForecast(
    forecastCase({
      today: '2026-12-20',
      actuals: [tx({ occurredOn: '2026-12-21' })],
      items: [item('2027-01-01', '40000'), item('2026-12-31', '30000')],
    }),
  );
  expect(result.currentMonth).toEqual({
    month: '2026-12',
    actualExpenseKrw: '0',
    expectedExpenseKrw: '30000',
  });
  expect(result.nextMonth).toMatchObject({ month: '2027-01', expectedExpenseKrw: '40000' });
});
