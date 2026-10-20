import { it, expect } from 'vitest';
import { expandSchedule } from '@/modules/schedules/expand';
import { projectDebt } from '@/modules/debts/project';
import { schedule, revision, SCHEDULE_ID } from '../support/schedule-fixtures';
import type { Debt, DebtTerms, DebtPayment } from '@/modules/debts/types';
const context = {
  kind: 'expense' as const,
  accountId: '00000000-0000-4000-8000-000000000001',
  toAccountId: null,
  categoryId: '00000000-0000-4000-8000-000000000002',
};
it('R1: 미래 조건 변경은 이전 회차의 유출·분류를 바꾸지 않는다', () => {
  const old = {
      ...revision({ effectiveFrom: '2026-10-01', firstOn: '2026-10-10', amount: '1000' }),
      ...context,
    },
    next = {
      ...old,
      effectiveFrom: '2026-11-01',
      kind: 'income' as const,
      categoryId: 'new-category',
    };
  const rows = expandSchedule({ ...schedule(), ...next }, [old, next], [], [], {
    from: '2026-10-01',
    to: '2026-11-30',
  });
  expect(
    rows.map((r) => ({ due: r.dueOn, direction: r.direction, categoryId: r.categoryId })),
  ).toEqual([
    { due: '2026-10-10', direction: 'out', categoryId: context.categoryId },
    { due: '2026-11-10', direction: 'in', categoryId: 'new-category' },
  ]);
});
it.each(['cancelled', 'active'] as const)(
  'R4: 선결제한 회차는 이후 %s 조건에도 원래 금액·날짜를 보존한다',
  (status) => {
    const first = {
        ...revision({ effectiveFrom: '2026-10-01', firstOn: '2026-10-10', amount: '1000' }),
        ...context,
      },
      next = { ...first, effectiveFrom: '2026-10-20', amount: '2000', status };
    const stored = {
      ...schedule(),
      ...context,
      occurrences: [{ scheduledOn: '2026-11-10', dueOn: '2026-11-10', amount: '1000', ...context }],
    };
    const ref = { source: 'schedule' as const, sourceId: SCHEDULE_ID, scheduledOn: '2026-11-10' };
    expect(
      expandSchedule(stored, [first, next], [], [ref], { from: '2026-11-01', to: '2026-11-30' }),
    ).toMatchObject([{ amount: '1000', state: 'paid', dueOn: '2026-11-10' }]);
    expect(
      expandSchedule(stored, [first, next], [], [], { from: '2026-11-01', to: '2026-11-30' }),
    ).toMatchObject([{ amount: '1000', state: 'pending' }]);
  },
);
const debt: Debt = {
  id: '00000000-0000-4000-8000-000000000005',
  name: '대출',
  principal: '100000',
  originalPrincipal: null,
  basisOn: '2026-10-01',
  accountId: context.accountId,
  categoryId: context.categoryId,
  version: 1,
};
const terms: DebtTerms = {
  effectiveFrom: '2026-10-01',
  annualRatePct: '12',
  monthlyPayment: '51000',
  payDay: 30,
};
it('R2: 중도 원금 전액 상환 뒤에도 당월 이자 회차를 남기고 실제 납부 후 완납한다', () => {
  const extra: DebtPayment = {
    id: 'extra',
    transactionId: 'extra-tx',
    paidOn: '2026-10-15',
    principal: '100000',
    interest: '0',
    fee: '0',
    kind: 'extra',
    scheduledOn: null,
  };
  const pending = projectDebt(debt, [terms], [extra], '2026-10-20');
  expect(pending.outstanding).toBe('0');
  expect(pending.status).not.toBe('paid');
  expect(pending.schedule).toMatchObject([
    { scheduledOn: '2026-10-30', principal: '0', interest: '1000', total: '1000' },
  ]);
  expect(pending.items[0].amount).toBe('1000');
  const regular: DebtPayment = {
    ...extra,
    id: 'interest',
    transactionId: 'interest-tx',
    kind: 'regular',
    scheduledOn: '2026-10-30',
    paidOn: '2026-10-20',
    principal: '0',
    interest: '1000',
  };
  expect(projectDebt(debt, [terms], [extra, regular], '2026-10-20').status).toBe('paid');
});
it('R3: 미래 납입액 증가가 현재 이자 부족분을 숨기거나 납입액을 올리지 않는다', () => {
  const result = projectDebt(
    debt,
    [
      { ...terms, payDay: 25, monthlyPayment: '500' },
      { ...terms, effectiveFrom: '2026-11-01', payDay: 25 },
    ],
    [],
    '2026-10-20',
  );
  expect(result.status).toBe('unpayable');
  expect(result.estimatedEndOn).toBeNull();
  expect(result.items.map((i) => i.amount)).toEqual(['500', '51000']);
});
it('R2: 원금 전액 상환 전의 미납 회차 이자도 한 회차만 남기지 않는다', () => {
  const extra: DebtPayment = {
    id: 'extra',
    transactionId: 'extra-tx',
    paidOn: '2026-10-15',
    principal: '100000',
    interest: '0',
    fee: '0',
    kind: 'extra',
    scheduledOn: null,
  };
  const result = projectDebt(
    { ...debt, basisOn: '2026-09-01' },
    [{ ...terms, effectiveFrom: '2026-09-01' }],
    [extra],
    '2026-10-20',
  );
  expect(result.items.map((i) => ({ on: i.dueOn, amount: i.amount }))).toEqual([
    { on: '2026-09-30', amount: '1000' },
    { on: '2026-10-30', amount: '1000' },
  ]);
});
