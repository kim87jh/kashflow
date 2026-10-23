// Month-level views shared by the dashboard, income page, budgets and summaries.
import { Decimal, sumMoney } from '@/modules/ledger/money';
import { calculateLedger } from '@/modules/ledger/calculate';
import { expandSchedule, anchoredDate } from '@/modules/schedules/expand';
import { debtPayments, projectStoredDebt } from '@/modules/debts/history';
import { cardBills, withCardTiming } from '@/modules/cards/billing';
import type { CashAccount, Category, PaymentMethod, Transaction } from '@/modules/ledger/types';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { StoredDebt } from '@/modules/debts/types';
import type { ForecastItem } from './types';
import { endOfMonth } from './calculate';

export type MonthSource = {
  accounts: CashAccount[];
  categories: Category[];
  transactions: Transaction[];
  schedules?: StoredSchedule[];
  debts?: StoredDebt[];
  paymentMethods?: PaymentMethod[];
};
export function previousMonth(month: string) {
  return anchoredDate(`${month}-01`, -1, 'month').slice(0, 7);
}
/** Every schedule occurrence (paid, pending or skipped) due inside the range. */
export function scheduleItems(source: MonthSource, from: string, to: string): ForecastItem[] {
  const settled = source.transactions.flatMap((t) => (t.occurrence ? [t.occurrence] : []));
  return withCardTiming(
    (source.schedules ?? []).flatMap((s) =>
      expandSchedule(s, s.revisions, s.exceptions, settled, {
        from: s.revisions.reduce((min, r) => (r.firstOn < min ? r.firstOn : min), from),
        to,
      }).filter((i) => i.dueOn >= from && i.dueOn <= to),
    ),
    source.paymentMethods ?? [],
  );
}
export function debtItems(source: MonthSource, today: string): ForecastItem[] {
  return (source.debts ?? []).flatMap((d) => projectStoredDebt(d, today).items);
}
/** Unpaid credit card bills from tomorrow through `to`; earlier bills already hit the account. */
export function cardBillItems(source: MonthSource, today: string, to: string): ForecastItem[] {
  return cardBills(source.paymentMethods ?? [], source.transactions)
    .filter((b) => b.billOn > today && b.billOn <= to && b.amount !== '0')
    .map((b) => ({
      ref: { source: 'card', sourceId: b.methodId, scheduledOn: b.billOn },
      dueOn: b.billOn,
      kind: 'card_bill',
      amount: b.amount,
      direction: new Decimal(b.amount).isNegative() ? 'in' : 'out',
      categoryId: null,
      state: 'pending',
    }));
}
export type MonthIncome = {
  month: string;
  receivedKrw: string;
  pendingKrw: string;
  totalKrw: string;
  pending: ForecastItem[];
  received: Transaction[];
};
/** 월 수입 = income already received this month + scheduled income still expected this month. */
export function monthIncome(source: MonthSource, month: string, today: string): MonthIncome {
  const received = source.transactions.filter(
    (t) => t.kind === 'income' && t.occurredOn.startsWith(month + '-') && t.occurredOn <= today,
  );
  const pending = scheduleItems(source, `${month}-01`, endOfMonth(month)).filter(
    (i) => i.kind === 'income' && i.state === 'pending',
  );
  const receivedKrw = sumMoney(received.map((t) => t.amount)),
    pendingKrw = sumMoney(pending.map((i) => i.amount));
  return {
    month,
    receivedKrw,
    pendingKrw,
    totalKrw: new Decimal(receivedKrw).plus(pendingKrw).toFixed(0),
    pending,
    received,
  };
}
export type FixedCosts = { debtKrw: string; scheduleKrw: string; totalKrw: string };
/** This month's debt/installment payments and subscription/recurring expenses, paid or still due. */
export function monthFixedCosts(source: MonthSource, month: string, today: string): FixedCosts {
  const from = `${month}-01`,
    to = endOfMonth(month);
  const inMonth = (t: Transaction) =>
    t.occurredOn >= from && t.occurredOn <= to && t.occurredOn <= today;
  // Installments due this month and already passed count as paid (see debtPayments).
  const paidDebt = (source.debts ?? []).flatMap((d) =>
    debtPayments(d, today)
      .filter((p) => p.paidOn >= from && p.paidOn <= to)
      .map((p) => ({ amount: sumMoney([p.principal, p.interest, p.fee]) })),
  );

  const dueDebt = debtItems(source, today).filter((i) => i.dueOn >= from && i.dueOn <= to);
  const paidSchedules = source.transactions.filter(
    (t) => t.kind === 'expense' && t.occurrence?.source === 'schedule' && inMonth(t),
  );
  const dueSchedules = scheduleItems(source, from, to).filter(
    (i) => i.state === 'pending' && (i.kind === 'subscription' || i.kind === 'expense'),
  );
  const debtKrw = sumMoney([...paidDebt.map((t) => t.amount), ...dueDebt.map((i) => i.amount)]);
  const scheduleKrw = sumMoney([
    ...paidSchedules.map((t) => t.amount),
    ...dueSchedules.map((i) => i.amount),
  ]);
  return { debtKrw, scheduleKrw, totalKrw: new Decimal(debtKrw).plus(scheduleKrw).toFixed(0) };
}
/** Net spending in essential categories for a month. */
export function essentialSpent(source: MonthSource, month: string, today: string): string {
  const totals = calculateLedger([], source.transactions, today, month);
  return sumMoney(
    source.categories.filter((c) => c.essential).map((c) => totals.categorySpent[c.id] ?? '0'),
  );
}
export type LivingBudget = {
  incomeKrw: string;
  fixed: FixedCosts;
  availableKrw: string;
  lastEssentialKrw: string;
  marginKrw: string;
  level: 'safe' | 'caution' | 'danger' | 'unknown';
  hasEssential: boolean;
};
/**
 * 가용 생활비 = 월 수입 − (부채·할부 상환 + 구독·정기 지출).
 * Compared with last month's essential spending: below it is danger, within 10% above is caution.
 */
export function livingBudget(source: MonthSource, today: string): LivingBudget {
  const month = today.slice(0, 7);
  const income = monthIncome(source, month, today),
    fixed = monthFixedCosts(source, month, today);
  const available = new Decimal(income.totalKrw).minus(fixed.totalKrw);
  const hasEssential = source.categories.some((c) => c.essential);
  const lastEssential = new Decimal(essentialSpent(source, previousMonth(month), today));
  const margin = available.minus(lastEssential);
  const level: LivingBudget['level'] = !hasEssential
    ? available.isNegative()
      ? 'danger'
      : 'unknown'
    : margin.isNegative()
      ? 'danger'
      : margin.lt(lastEssential.mul(0.1))
        ? 'caution'
        : 'safe';
  return {
    incomeKrw: income.totalKrw,
    fixed,
    availableKrw: available.toFixed(0),
    lastEssentialKrw: lastEssential.toFixed(0),
    marginKrw: margin.toFixed(0),
    level,
    hasEssential,
  };
}
export function monthEndOf(month: string) {
  return endOfMonth(month);
}
