import { it, expect } from 'vitest';
import { projectDebt } from '@/modules/debts/project';
import type { Debt, DebtTerms, DebtPayment } from '@/modules/debts/types';
const debt: Debt = {
  id: '00000000-0000-4000-8000-000000000005',
  name: '대출',
  principal: '100000',
  originalPrincipal: null,
  basisOn: '2026-11-01',
  accountId: '00000000-0000-4000-8000-000000000001',
  categoryId: '00000000-0000-4000-8000-000000000002',
  version: 1,
};
const terms: DebtTerms = {
  effectiveFrom: '2026-11-01',
  annualRatePct: '12',
  monthlyPayment: '51000',
  payDay: 1,
};
function payment(overrides: Partial<DebtPayment> = {}): DebtPayment {
  return {
    id: '00000000-0000-4000-8000-000000000006',
    transactionId: '00000000-0000-4000-8000-000000000007',
    paidOn: '2026-11-01',
    principal: '50000',
    interest: '1000',
    fee: '0',
    kind: 'regular',
    scheduledOn: '2026-11-01',
    ...overrides,
  };
}
it('실제 원금은 예정으로 감소하지 않으며 마지막 회차와 완료일을 조정한다', () => {
  const result = projectDebt(debt, [terms], [], '2026-11-01');
  expect(result.outstanding).toBe('100000');
  expect(result.schedule.map((x) => x.total)).toEqual(['51000', '50500']);
  expect(result.estimatedEndOn).toBe('2026-12-01');
  expect(result.status).toBe('amortizing');
});
it('납입액이 이자 이하이면 완료일을 만들지 않는다', () => {
  const result = projectDebt(debt, [{ ...terms, monthlyPayment: '1000' }], [], '2026-11-01');
  expect(result.status).toBe('unpayable');
  expect(result.estimatedEndOn).toBeNull();
});
it('무이자·금리 적용 이력을 반영한다', () => {
  expect(
    projectDebt(
      debt,
      [{ ...terms, annualRatePct: '0', monthlyPayment: '60000' }],
      [],
      '2026-11-01',
    ).schedule.map((x) => x.total),
  ).toEqual(['60000', '40000']);
  expect(
    projectDebt(
      debt,
      [terms, { ...terms, effectiveFrom: '2026-12-01', annualRatePct: '24' }],
      [],
      '2026-11-01',
    ).schedule.map((x) => x.total),
  ).toEqual(['51000', '51000']);
});
it('실제 상환을 한 번 차감하고 취소하면 원금을 복원한다', () => {
  const paid = projectDebt(debt, [terms], [payment()], '2026-11-02');
  expect(paid.outstanding).toBe('50000');
  expect(paid.schedule.map((x) => x.total)).toEqual(['50500']);
  expect(projectDebt(debt, [terms], [], '2026-11-02').outstanding).toBe('100000');
});
it('기준일 이전 상환과 미래 실제 납부를 현재 원금에서 제외한다', () => {
  const result = projectDebt(
    debt,
    [terms],
    [payment({ paidOn: '2026-10-31' }), payment({ paidOn: '2026-11-02' })],
    '2026-11-01',
  );
  expect(result.outstanding).toBe('100000');
});
it('월 중간 추가 상환은 해당 주기 이자를 바꾸지 않는다', () => {
  const result = projectDebt(
    debt,
    [{ ...terms, payDay: 30 }],
    [
      payment({
        paidOn: '2026-11-15',
        kind: 'extra',
        scheduledOn: null,
        principal: '50000',
        interest: '0',
      }),
    ],
    '2026-11-20',
  );
  expect(result.outstanding).toBe('50000');
  expect(result.schedule[0]).toMatchObject({
    scheduledOn: '2026-11-30',
    interest: '1000',
    principal: '50000',
    total: '51000',
  });
});
it('연체와 미래 예정 원금의 합은 실제 잔여 원금과 같다', () => {
  const result = projectDebt(
    { ...debt, basisOn: '2026-09-01' },
    [{ ...terms, effectiveFrom: '2026-09-01', monthlyPayment: '20000' }],
    [],
    '2026-11-20',
  );
  expect(result.outstanding).toBe('100000');
  expect(result.schedule.reduce((sum, x) => sum + BigInt(x.principal), 0n)).toBe(100000n);
  expect(new Set(result.items.map((x) => x.ref.scheduledOn)).size).toBe(result.items.length);
});
it('완납과 1200회차 초과를 명시한다', () => {
  expect(
    projectDebt(debt, [terms], [payment({ principal: '100000', interest: '0' })], '2026-11-01')
      .status,
  ).toBe('paid');
  const result = projectDebt(
    { ...debt, principal: '10000000' },
    [{ ...terms, monthlyPayment: '1', annualRatePct: '0' }],
    [],
    '2026-11-01',
  );
  expect(result.status).toBe('beyond_horizon');
  expect(result.estimatedEndOn).toBeNull();
  expect(result.schedule).toHaveLength(1200);
});
