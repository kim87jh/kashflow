import type { OccurrenceRef, LocalDate, TransactionKind, Money } from '@/modules/ledger/types';
export type CardBillRef = { source: 'card'; sourceId: string; scheduledOn: LocalDate };
export type ForecastItem = {
  ref: OccurrenceRef | CardBillRef;
  dueOn: LocalDate;
  kind: TransactionKind | 'subscription' | 'card_bill';
  amount: Money;
  direction: 'in' | 'out' | 'neutral';
  categoryId: string | null;
  state: 'pending' | 'paid' | 'skipped';
  /** Card the occurrence is paid with, if any. */
  paymentMethodId?: string | null;
  /** When the cash actually leaves the account: a credit card's pay day, otherwise `dueOn`. */
  cashOn?: LocalDate;
  currency?: 'USD' | 'JPY' | 'EUR' | null;
  foreignAmount?: string | null;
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
