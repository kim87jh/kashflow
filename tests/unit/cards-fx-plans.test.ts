import { describe, expect, it } from 'vitest';
import { estimateKrw, formatForeign } from '@/modules/fx/currency';
import {
  dueDates,
  installmentHistory,
  installmentPayment,
  installmentProgress,
} from '@/modules/debts/history';
import { projectDebt } from '@/modules/debts/project';
import { debtPayments, projectStoredDebt } from '@/modules/debts/history';
import { debtSummary, recurringSummary } from '@/modules/forecast/summaries';
import { monthFixedCosts } from '@/modules/forecast/month';
import { nextMonthly } from '@/modules/income/dates';
import { cashDate, withCardTiming } from '@/modules/cards/billing';
import { buildForecast } from '@/modules/forecast/calculate';
import { currentPlan, expandSchedule } from '@/modules/schedules/expand';
import { remainingValue } from '@/modules/schedules/plan';
import type { DebtTerms, StoredDebt } from '@/modules/debts/types';
import type { PaymentMethod } from '@/modules/ledger/types';
import type { ScheduleRevision, StoredSchedule } from '@/modules/schedules/types';
import { forecastCase, item } from '../support/forecast-fixtures';
import { ACCOUNT_ID, CATEGORY_ID } from '../support/ledger-fixtures';

const CARD_ID = '00000000-0000-4000-8000-000000000010';
const card = (closingDay = 31, payDay = 14): PaymentMethod => ({
  id: CARD_ID,
  name: '신한카드',
  kind: 'credit',
  accountId: ACCOUNT_ID,
  closingDay,
  payDay,
  archived: false,
  version: 1,
});

describe('foreign currency', () => {
  it('estimates KRW as amount × rate × (1 + fee%) rounded to the won', () => {
    expect(estimateKrw('20', '1398.2')).toBe('27964');
    expect(estimateKrw('20', '1398.2', '1.4')).toBe('28355'); // 27964 × 1.014 = 28355.496
    expect(estimateKrw('1200', '9.31', '0')).toBe('11172');
  });
  it('formats the original currency', () => {
    expect(formatForeign('USD', '9.99')).toBe('$9.99');
    expect(formatForeign('JPY', '1200')).toBe('¥1,200');
    expect(formatForeign('EUR', '1234.5')).toBe('€1,234.50');
  });
});

describe('past installments', () => {
  const debt = { principal: '1000000', basisOn: '2026-06-10' };
  const terms: DebtTerms[] = [
    { effectiveFrom: '2026-06-10', annualRatePct: '12', monthlyPayment: '100000', payDay: 25 },
  ];
  it('lists every pay day that has passed, numbered from 1', () => {
    expect(dueDates(debt, terms, '2026-10-23').map((d) => [d.no, d.due])).toEqual([
      [1, '2026-06-25'],
      [2, '2026-07-25'],
      [3, '2026-08-25'],
      [4, '2026-09-25'],
    ]);
    expect(dueDates(debt, terms, '2026-06-20')).toEqual([]);
  });
  it('splits each payment into interest (balance × rate ÷ 12) and principal', () => {
    const rows = installmentHistory(debt, terms, [], '2026-10-23', {}, true);
    expect(rows.map((r) => [r.interest, r.principal, r.balanceAfter])).toEqual([
      ['10000', '90000', '910000'],
      ['9100', '90900', '819100'],
      ['8191', '91809', '727291'],
      ['7273', '92727', '634564'],
    ]);
    expect(rows.every((r) => r.paid && r.changed)).toBe(true);
  });
  it('applies edited amounts and unpaid rows to later balances', () => {
    const rows = installmentHistory(
      debt,
      terms,
      [],
      '2026-10-23',
      { '2026-07-25': { paid: false }, '2026-08-25': { amount: '120000' } },
      true,
    );
    expect(rows[1]).toMatchObject({ paid: false, principal: '0', balanceAfter: '910000' });
    expect(rows[2]).toMatchObject({ amount: '120000', interest: '9100', principal: '110900' });
    expect(rows[3].balanceAfter).toBe('707091'); // 799,100 − (100,000 − 7,991)
  });
  it('keeps recorded payments and marks only real differences as changed', () => {
    const payment = {
      id: 'p1',
      transactionId: 't1',
      paidOn: '2026-06-25',
      principal: '90000',
      interest: '10000',
      fee: '0',
      kind: 'regular' as const,
      scheduledOn: '2026-06-25',
    };
    const rows = installmentHistory(debt, terms, [payment], '2026-10-23');
    expect(rows[0]).toMatchObject({ paid: true, changed: false, payment });
    expect(rows[1]).toMatchObject({ paid: false, changed: false });
  });
  it('reports the current installment number and the next one', () => {
    expect(installmentProgress(debt, terms, '2026-10-23', 12)).toEqual({
      passed: 4,
      nextNo: 5,
      nextOn: '2026-10-25',
      total: 12,
    });
  });
  it('starts card installments on the first card bill after the purchase', () => {
    const first = cashDate('2026-10-20', card(15, 14));
    expect(first).toBe('2026-12-14');
    const dates = dueDates(
      { principal: '1200000', basisOn: '2026-10-20', firstDueOn: first },
      [{ effectiveFrom: '2026-10-20', annualRatePct: '0', monthlyPayment: '100000', payDay: 14 }],
      '2027-01-31',
    );
    expect(dates.map((d) => d.due)).toEqual(['2026-12-14', '2027-01-14']);
    const loan: StoredDebt = {
      id: '00000000-0000-4000-8000-000000000020',
      name: '노트북 할부',
      principal: '1200000',
      originalPrincipal: null,
      basisOn: '2026-10-20',
      firstDueOn: first,
      accountId: ACCOUNT_ID,
      categoryId: CATEGORY_ID,
      paymentMethodId: CARD_ID,
      version: 1,
      terms: [
        { effectiveFrom: '2026-10-20', annualRatePct: '0', monthlyPayment: '100000', payDay: 14 },
      ],
      payments: [],
    };
    const p = projectDebt(loan, loan.terms, loan.payments, '2026-10-23');
    expect(p.schedule[0].scheduledOn).toBe('2026-12-14');
    expect(p.schedule).toHaveLength(12);
  });
  it('computes monthly payments from a number of months', () => {
    expect(installmentPayment('1200000', '0', 12)).toBe('100000');
    expect(installmentPayment('1000000', '0', 3)).toBe('333334');
    // 원리금균등: 1,000,000 × 0.01 ÷ (1 − 1.01^−12) = 88,848.79 → 88,849
    expect(installmentPayment('1000000', '12', 12)).toBe('88849');
  });
});

describe('credit card timing in forecasts', () => {
  it('moves a planned card charge to the card bill date for cash, not for spending', () => {
    const input = forecastCase();
    input.items = withCardTiming(
      input.items.map((i) => (i.dueOn === '2026-10-31' ? { ...i, paymentMethodId: CARD_ID } : i)),
      [card()],
    );
    expect(input.items.find((i) => i.dueOn === '2026-10-31')?.cashOn).toBe('2026-11-14');
    const result = buildForecast(input);
    expect(result.currentMonth.expectedExpenseKrw).toBe('40000');
    // 90,000 + 50,000 income − 20,000 overdue; the card charge leaves in November.
    expect(result.monthEndCashKrw).toBe('120000');
  });
  it('leaves check cards and accounts on the due date', () => {
    const check = { ...card(), kind: 'check' as const, closingDay: null, payDay: null };
    const [i] = withCardTiming([{ ...item('2026-10-31', '1'), paymentMethodId: CARD_ID }], [check]);
    expect(i.cashOn).toBe('2026-10-31');
  });
});

describe('subscription plan change', () => {
  const revisions: ScheduleRevision[] = [
    {
      effectiveFrom: '2026-03-10',
      firstOn: '2026-03-10',
      interval: 'year',
      amount: '120000',
      status: 'active',
    },
    {
      effectiveFrom: '2026-09-05',
      firstOn: '2026-09-05',
      interval: 'once',
      amount: '15000',
      status: 'active',
    },
    {
      effectiveFrom: '2026-09-06',
      firstOn: '2026-10-05',
      interval: 'month',
      amount: '30000',
      status: 'active',
    },
  ];
  const schedule: StoredSchedule = {
    id: '00000000-0000-4000-8000-000000000030',
    name: 'AI 구독',
    kind: 'subscription',
    accountId: ACCOUNT_ID,
    toAccountId: null,
    categoryId: CATEGORY_ID,
    version: 1,
    revisions,
    exceptions: [],
  };
  it('bills the annual plan, the one-time difference, then the new monthly plan', () => {
    const items = expandSchedule(schedule, revisions, [], [], {
      from: '2026-01-01',
      to: '2027-04-30',
    });
    expect(items.map((i) => [i.dueOn, i.amount])).toEqual([
      ['2026-03-10', '120000'],
      ['2026-09-05', '15000'],
      ['2026-10-05', '30000'],
      ['2026-11-05', '30000'],
      ['2026-12-05', '30000'],
      ['2027-01-05', '30000'],
      ['2027-02-05', '30000'],
      ['2027-03-05', '30000'],
      ['2027-04-05', '30000'],
    ]);
  });
  it('shows the new plan, not the one-time charge, as the current plan', () => {
    expect(currentPlan(revisions, '2026-09-05')?.amount).toBe('30000');
    expect(currentPlan(revisions, '2026-08-01')?.amount).toBe('120000');
  });
  it('estimates the unused part of the old plan for reference', () => {
    expect(remainingValue(revisions[0], '2026-09-05')).toMatchObject({
      start: '2026-03-10',
      end: '2027-03-10',
      left: 186,
      total: 365,
      value: '61151',
    });
  });
});

describe('repayments without separate records', () => {
  const loan: StoredDebt = {
    id: '00000000-0000-4000-8000-000000000040',
    name: '신용대출',
    principal: '1000000',
    originalPrincipal: null,
    basisOn: '2026-06-10',
    accountId: ACCOUNT_ID,
    categoryId: CATEGORY_ID,
    version: 1,
    terms: [
      { effectiveFrom: '2026-06-10', annualRatePct: '12', monthlyPayment: '100000', payDay: 25 },
    ],
    payments: [],
  };
  it('treats every passed installment as paid at its calculated amount', () => {
    const paid = debtPayments(loan, '2026-10-23');
    expect(paid.map((p) => p.scheduledOn)).toEqual([
      '2026-06-25',
      '2026-07-25',
      '2026-08-25',
      '2026-09-25',
    ]);
    expect(projectStoredDebt(loan, '2026-10-23').outstanding).toBe('634564');
  });
  it('keeps installments marked unpaid as due, and uses changed amounts', () => {
    const marked = {
      ...loan,
      installments: { '2026-07-25': { paid: false }, '2026-08-25': { amount: '120000' } },
    };
    expect(debtPayments(marked, '2026-10-23').map((p) => p.scheduledOn)).toEqual([
      '2026-06-25',
      '2026-08-25',
      '2026-09-25',
    ]);
    const p = projectStoredDebt(marked, '2026-10-23');
    expect(p.items[0].dueOn).toBe('2026-07-25');
    expect(p.outstanding).toBe('707091');
  });
  it('splits category totals into repaid and remaining principal', () => {
    const summary = debtSummary([loan], '2026-10-23');
    expect(summary.byCategory[0]).toMatchObject({
      monthlyKrw: '100000',
      outstandingKrw: '634564',
      paidKrw: '365436',
    });
  });
  it("counts this month's passed and upcoming installments as fixed costs", () => {
    const source = {
      accounts: [],
      categories: [],
      transactions: [],
      debts: [{ ...loan, terms: [{ ...loan.terms[0], payDay: 10 }] }],
    };
    // 10월 10일 회차는 지났으니 납부, 다음은 11월 → 이번 달은 한 회차만.
    expect(monthFixedCosts(source, '2026-10', '2026-10-23').debtKrw).toBe('100000');
  });
});

describe('form inputs that are not filled in yet', () => {
  it('does not compute a remaining value without an amount', () => {
    expect(
      remainingValue(
        {
          effectiveFrom: '2026-03-10',
          firstOn: '2026-03-10',
          interval: 'year',
          amount: '',
          status: 'active',
        },
        '2026-09-05',
      ),
    ).toBeNull();
    expect(
      remainingValue(
        {
          effectiveFrom: '2026-03-10',
          firstOn: '2026-03-10',
          interval: 'year',
          amount: '120000',
          status: 'active',
          currency: 'USD',
          foreignAmount: '',
        },
        '',
      ),
    ).toBeNull();
  });
  it('finds the next monthly payday, clamping to the end of short months', () => {
    expect(nextMonthly('2026-10-23', 25)).toBe('2026-10-25');
    expect(nextMonthly('2026-10-23', 10)).toBe('2026-11-10');
    expect(nextMonthly('2027-01-31', 31)).toBe('2027-01-31');
    expect(nextMonthly('2027-02-01', 31)).toBe('2027-02-28');
  });
});

describe('정기 지출 summary', () => {
  it('adds subscriptions and recurring expenses together, per category and in total', () => {
    const base = {
      accountId: ACCOUNT_ID,
      toAccountId: null,
      version: 1,
      exceptions: [],
    };
    const schedules: StoredSchedule[] = [
      {
        ...base,
        id: 'a',
        name: '넷플릭스',
        kind: 'subscription',
        categoryId: CATEGORY_ID,
        revisions: [
          {
            effectiveFrom: '2026-01-01',
            firstOn: '2026-01-05',
            interval: 'month',
            amount: '17000',
            status: 'active',
          },
        ],
      },
      {
        ...base,
        id: 'b',
        name: '보험료',
        kind: 'expense',
        categoryId: CATEGORY_ID,
        revisions: [
          {
            effectiveFrom: '2026-01-01',
            firstOn: '2026-03-10',
            interval: 'year',
            amount: '120000',
            status: 'active',
          },
        ],
      },
      {
        ...base,
        id: 'c',
        name: '해지',
        kind: 'expense',
        categoryId: CATEGORY_ID,
        revisions: [
          {
            effectiveFrom: '2026-01-01',
            firstOn: '2026-01-01',
            interval: 'month',
            amount: '9999',
            status: 'cancelled',
          },
        ],
      },
    ];
    expect(recurringSummary(schedules, '2026-10-27')).toEqual({
      count: 2,
      monthlyKrw: '27000',
      yearlyKrw: '324000',
      byCategory: [{ categoryId: CATEGORY_ID, count: 2, monthlyKrw: '27000' }],
    });
  });
});
