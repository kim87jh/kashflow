import { describe, it, expect } from 'vitest';
import { cardCycle, cardBills } from '@/modules/cards/billing';
import { accountBalances, calculateLedger } from '@/modules/ledger/calculate';
import {
  budgetBar,
  monthOnlyNotice,
  percentOf,
  resolveBudgetCap,
  summarizeBudget,
} from '@/modules/budgets/calculate';
import { livingBudget, monthFixedCosts, monthIncome } from '@/modules/forecast/month';
import { makeDashboard } from '@/modules/forecast/snapshot';
import type { Category, PaymentMethod } from '@/modules/ledger/types';
import type { StoredSchedule } from '@/modules/schedules/types';
import { ACCOUNT_ID, CATEGORY_ID, account, tx } from '../support/ledger-fixtures';
import { schedule, revision } from '../support/schedule-fixtures';

const card = (o: Partial<PaymentMethod> = {}): PaymentMethod => ({
  id: '00000000-0000-4000-8000-0000000000c1',
  name: '신용카드',
  kind: 'credit',
  accountId: ACCOUNT_ID,
  closingDay: 31,
  payDay: 14,
  archived: false,
  version: 1,
  ...o,
});
const category = (o: Partial<Category> = {}): Category => ({
  id: CATEGORY_ID,
  name: '식비',
  kind: 'expense',
  favorite: false,
  essential: false,
  archived: false,
  version: 1,
  ...o,
});

describe('credit card billing', () => {
  it('bills a month-end statement on the next pay day', () => {
    expect(cardCycle('2026-10-05', 31, 14)).toEqual({
      closeOn: '2026-10-31',
      billOn: '2026-11-14',
    });
    expect(cardCycle('2026-02-28', 31, 14)).toEqual({
      closeOn: '2026-02-28',
      billOn: '2026-03-14',
    });
  });
  it('handles mid-month closing and same-month pay days', () => {
    expect(cardCycle('2026-10-10', 15, 25)).toEqual({
      closeOn: '2026-10-15',
      billOn: '2026-10-25',
    });
    expect(cardCycle('2026-10-20', 15, 25)).toEqual({
      closeOn: '2026-11-15',
      billOn: '2026-11-25',
    });
    expect(cardCycle('2026-12-20', 15, 10)).toEqual({
      closeOn: '2027-01-15',
      billOn: '2027-02-10',
    });
    expect(cardCycle('2026-01-31', 30, 1)).toEqual({ closeOn: '2026-02-28', billOn: '2026-03-01' });
  });
  it('groups purchases and refunds into one bill per pay day', () => {
    const m = card();
    const bills = cardBills(
      [m],
      [
        tx({ id: 'a', amount: '30000', occurredOn: '2026-10-03', paymentMethodId: m.id }),
        tx({ id: 'b', amount: '20000', occurredOn: '2026-10-25', paymentMethodId: m.id }),
        tx({
          id: 'c',
          kind: 'refund',
          amount: '5000',
          occurredOn: '2026-10-26',
          paymentMethodId: m.id,
        }),
        tx({ id: 'd', amount: '9000', occurredOn: '2026-11-02', paymentMethodId: m.id }),
        tx({ id: 'e', amount: '7000', occurredOn: '2026-10-04' }),
      ],
    );
    expect(bills.map((b) => [b.billOn, b.amount, b.count])).toEqual([
      ['2026-11-14', '45000', 3],
      ['2026-12-14', '9000', 1],
    ]);
  });
  it('keeps card spending in the budget month but moves cash out on the pay day', () => {
    const m = card(),
      txs = [tx({ amount: '30000', occurredOn: '2026-10-03', paymentMethodId: m.id })];
    expect(calculateLedger([account()], txs, '2026-10-20', '2026-10', [m])).toMatchObject({
      cashKrw: '100000',
      expenseKrw: '30000',
    });
    expect(accountBalances([account()], txs, '2026-11-14', [m])[ACCOUNT_ID]).toBe('70000');
    // A check card (or no method) leaves the account immediately.
    const check = card({ kind: 'check', closingDay: null, payDay: null });
    expect(
      accountBalances([account()], [{ ...txs[0], paymentMethodId: check.id }], '2026-10-20', [
        check,
      ])[ACCOUNT_ID],
    ).toBe('70000');
  });
  it('shows upcoming card bills in the month-end forecast without double counting spending', () => {
    const m = card({ closingDay: 15, payDay: 25 });
    const result = makeDashboard(
      {
        accounts: [account()],
        categories: [category()],
        transactions: [tx({ amount: '40000', occurredOn: '2026-10-10', paymentMethodId: m.id })],
        paymentMethods: [m],
      },
      '2026-10-20',
    );
    expect(result.forecast.items.map((i) => [i.kind, i.dueOn, i.amount])).toEqual([
      ['card_bill', '2026-10-25', '40000'],
    ]);
    expect(result.forecast.monthEndCashKrw).toBe('60000');
    expect(result.forecast.currentMonth.expectedExpenseKrw).toBe('40000');
  });
});

describe('category budgets', () => {
  const rules = [
    {
      categoryId: 'food',
      cap: null,
      capPercent: '10',
      effectiveMonth: '2026-10',
      scope: 'default' as const,
    },
    { categoryId: 'food', cap: '50000', effectiveMonth: '2026-11', scope: 'month' as const },
  ];
  it('turns a percent of monthly income into a won limit', () => {
    expect(percentOf('3000000', '12.5')).toBe('375000');
    expect(resolveBudgetCap(rules, 'food', '2026-10', '3000000')).toBe('300000');
    expect(resolveBudgetCap(rules, 'food', '2026-11', '3000000')).toBe('50000');
    expect(resolveBudgetCap(rules, 'food', '2026-12', '2000000')).toBe('200000');
    expect(resolveBudgetCap(rules, 'food', '2026-12')).toBe('0');
  });
  it('flags month-only limits now and the month after', () => {
    expect(monthOnlyNotice(rules, 'food', '2026-11', '2026-10')).toBe('this-month-only');
    expect(monthOnlyNotice(rules, 'food', '2026-12', '2026-11')).toBeNull();
    const only = [
      { categoryId: 'x', cap: '1000', effectiveMonth: '2026-11', scope: 'month' as const },
    ];
    expect(monthOnlyNotice(only, 'x', '2026-12', '2026-11')).toBe('reset-needed');
    expect(monthOnlyNotice(only, 'x', '2027-01', '2026-12')).toBeNull();
  });
  it('separates near-limit and overflow in the bar', () => {
    expect(budgetBar(summarizeBudget('100000', '50000'))).toMatchObject({ level: 'ok', fill: 50 });
    expect(budgetBar(summarizeBudget('100000', '85000'))).toMatchObject({
      level: 'near',
      fill: 85,
    });
    expect(budgetBar(summarizeBudget('100000', '100000'))).toMatchObject({
      level: 'reached',
      fill: 100,
    });
    expect(budgetBar(summarizeBudget('100000', '125000'))).toMatchObject({
      level: 'over',
      fill: 80,
      overflow: 20,
    });
    expect(budgetBar(summarizeBudget(null, '1'))).toMatchObject({ level: 'unset', fill: 0 });
  });
});

describe('monthly income and living budget', () => {
  const salary: StoredSchedule = {
    ...schedule({ id: 'sal', kind: 'income', categoryId: 'inc' }),
    revisions: [
      revision({ firstOn: '2026-10-25', effectiveFrom: '2026-10-01', amount: '3000000' }),
    ],
    exceptions: [],
  };
  const netflix: StoredSchedule = {
    ...schedule({ id: 'nf', kind: 'subscription' }),
    revisions: [revision({ firstOn: '2026-10-05', effectiveFrom: '2026-10-01', amount: '17000' })],
    exceptions: [],
  };
  const base = {
    accounts: [account()],
    categories: [category({ essential: true })],
    transactions: [
      tx({
        id: 'i1',
        kind: 'income',
        amount: '500000',
        occurredOn: '2026-10-02',
        categoryId: 'inc',
      }),
      tx({
        id: 'p1',
        amount: '17000',
        occurredOn: '2026-10-05',
        occurrence: { source: 'schedule', sourceId: 'nf', scheduledOn: '2026-10-05' },
      }),
      tx({ id: 'e9', amount: '2600000', occurredOn: '2026-09-15' }),
    ],
    schedules: [salary, netflix],
  };
  it('adds income still expected this month to income received', () => {
    expect(monthIncome(base, '2026-10', '2026-10-20')).toMatchObject({
      receivedKrw: '500000',
      pendingKrw: '3000000',
      totalKrw: '3500000',
    });
  });
  it('counts paid and due subscriptions once', () => {
    expect(monthFixedCosts(base, '2026-10', '2026-10-20')).toEqual({
      debtKrw: '0',
      scheduleKrw: '17000',
      totalKrw: '17000',
    });
  });
  it('warns when what is left is below last month essentials', () => {
    const safe = livingBudget(base, '2026-10-20');
    expect(safe).toMatchObject({
      availableKrw: '3483000',
      lastEssentialKrw: '2600000',
      level: 'safe',
    });
    const tight = livingBudget(
      {
        ...base,
        transactions: [
          ...base.transactions,
          tx({ id: 'e8', amount: '700000', occurredOn: '2026-09-20' }),
        ],
      },
      '2026-10-20',
    );
    expect(tight).toMatchObject({ lastEssentialKrw: '3300000', level: 'caution' });
    const danger = livingBudget(
      {
        ...base,
        transactions: [
          ...base.transactions,
          tx({ id: 'e7', amount: '1000000', occurredOn: '2026-09-20' }),
        ],
      },
      '2026-10-20',
    );
    expect(danger.level).toBe('danger');
    expect(livingBudget({ ...base, categories: [category()] }, '2026-10-20').level).toBe('unknown');
  });
});
