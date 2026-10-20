import type { ForecastInput, ForecastItem } from '@/modules/forecast/types';
import { tx, CATEGORY_ID } from './ledger-fixtures';
export function item(
  dueOn: string,
  amount: string,
  direction: 'in' | 'out' | 'neutral' = 'out',
  kind: ForecastItem['kind'] = 'expense',
): ForecastItem {
  return {
    ref: {
      source: 'schedule',
      sourceId: '00000000-0000-4000-8000-000000000004',
      scheduledOn: dueOn,
    },
    dueOn,
    kind,
    amount,
    direction,
    categoryId: CATEGORY_ID,
    state: 'pending',
  };
}
export function forecastCase(overrides: Partial<ForecastInput> = {}): ForecastInput {
  return {
    today: '2026-10-20',
    currentCashKrw: '90000',
    actuals: [tx()],
    items: [
      item('2026-10-25', '50000', 'in', 'income'),
      item('2026-10-31', '30000'),
      item('2026-09-30', '20000'),
      item('2026-10-01', '100000', 'in', 'income'),
      item('2026-11-01', '40000'),
    ],
    ...overrides,
  };
}
