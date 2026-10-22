import type { CashAccount, Category, PaymentMethod, Transaction } from '@/modules/ledger/types';
import type { BudgetRule } from '@/modules/budgets/types';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { StoredDebt } from '@/modules/debts/types';
import { calculateLedger } from '@/modules/ledger/calculate';
import { resolveBudgetCap, summarizeBudget } from '@/modules/budgets/calculate';
import { anchoredDate } from '@/modules/schedules/expand';
import { buildForecast, endOfMonth } from './calculate';
import { cardBillItems, debtItems, livingBudget, monthIncome, scheduleItems } from './month';
export type DashboardSource = {
  accounts: CashAccount[];
  categories: Category[];
  transactions: Transaction[];
  budgets?: BudgetRule[];
  schedules?: StoredSchedule[];
  debts?: StoredDebt[];
  paymentMethods?: PaymentMethod[];
};
export function makeDashboard(source: DashboardSource, today: string) {
  const month = today.slice(0, 7),
    methods = source.paymentMethods ?? [],
    totals = calculateLedger(source.accounts, source.transactions, today, month, methods);
  const ledger = {
    accounts: source.accounts,
    categories: source.categories,
    transactions: source.transactions,
    totals,
  };
  const income = monthIncome(source, month, today);
  const budgets = Object.fromEntries(
    source.categories
      .filter((c) => c.kind === 'expense')
      .map((c) => [
        c.id,
        summarizeBudget(
          resolveBudgetCap(source.budgets ?? [], c.id, month, income.totalKrw),
          totals.categorySpent[c.id] ?? '0',
        ),
      ]),
  );
  const to = endOfMonth(anchoredDate(today, 1, 'month').slice(0, 7));
  const schedules = scheduleItems(source, '0000-01-01', to);
  return {
    ledger,
    budgets,
    income,
    living: livingBudget(source, today),
    forecast: buildForecast({
      today,
      currentCashKrw: totals.cashKrw,
      actuals: source.transactions,
      items: [...schedules, ...debtItems(source, today), ...cardBillItems(source, today, to)],
    }),
  };
}
