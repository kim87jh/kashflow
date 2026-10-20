import type { OccurrenceRef, LocalDate, TransactionKind, Money } from '@/modules/ledger/types';
export type ForecastItem = {
  ref: OccurrenceRef;
  dueOn: LocalDate;
  kind: TransactionKind | 'subscription';
  amount: Money;
  direction: 'in' | 'out' | 'neutral';
  categoryId: string | null;
  state: 'pending' | 'paid' | 'skipped';
};
import type { Transaction, Month } from '@/modules/ledger/types';
export type ForecastInput = {
  today: LocalDate;
  currentCashKrw: Money;
  actuals: Transaction[];
  items: ForecastItem[];
};
export type MonthForecast = { month: Month; actualExpenseKrw: Money; expectedExpenseKrw: Money };
export type ForecastSummary = {
  currentMonth: MonthForecast;
  nextMonth: MonthForecast;
  monthEndCashKrw: Money;
  overdueOutKrw: Money;
  items: ForecastItem[];
};
