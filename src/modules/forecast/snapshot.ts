import type { CashAccount, Category, Transaction } from '@/modules/ledger/types';
import type { BudgetRule } from '@/modules/budgets/types';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { StoredDebt } from '@/modules/debts/types';
import { calculateLedger } from '@/modules/ledger/calculate';
import { resolveBudgetCap, summarizeBudget } from '@/modules/budgets/calculate';
import { expandSchedule, anchoredDate } from '@/modules/schedules/expand';
import { projectDebt } from '@/modules/debts/project';
import { buildForecast, endOfMonth } from './calculate';
export type DashboardSource = {
  accounts: CashAccount[];
  categories: Category[];
  transactions: Transaction[];
  budgets?: BudgetRule[];
  schedules?: StoredSchedule[];
  debts?: StoredDebt[];
};
export function makeDashboard(source: DashboardSource, today: string) {
  const month = today.slice(0, 7),
    totals = calculateLedger(source.accounts, source.transactions, today, month);
  const ledger = {
    accounts: source.accounts,
    categories: source.categories,
    transactions: source.transactions,
    totals,
  };
  const budgets = Object.fromEntries(
    source.categories
      .filter((c) => c.kind === 'expense')
      .map((c) => [
        c.id,
        summarizeBudget(
          resolveBudgetCap(source.budgets ?? [], c.id, month),
          totals.categorySpent[c.id] ?? '0',
        ),
      ]),
  );
  const settled = source.transactions.flatMap((t) => (t.occurrence ? [t.occurrence] : [])),
    to = endOfMonth(anchoredDate(today, 1, 'month').slice(0, 7));
  const schedules = (source.schedules ?? []).flatMap((s) =>
    expandSchedule(s, s.revisions, s.exceptions, settled, {
      from: s.revisions.reduce((min, r) => (r.firstOn < min ? r.firstOn : min), today),
      to,
    }),
  );
  const debts = (source.debts ?? []).flatMap(
    (d) => projectDebt(d, d.terms, d.payments, today).items,
  );
  return {
    ledger,
    budgets,
    forecast: buildForecast({
      today,
      currentCashKrw: totals.cashKrw,
      actuals: source.transactions,
      items: [...schedules, ...debts],
    }),
  };
}
