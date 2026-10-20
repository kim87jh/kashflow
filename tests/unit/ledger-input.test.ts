import { it, expect } from 'vitest';
import { transactionSchema } from '@/modules/ledger/schema';
import { tx } from '../support/ledger-fixtures';
it.each(['', '-1', 'NaN', 'Infinity', '9223372036854775808', '1.5'])(
  '잘못된 원화 금액 %s를 거부한다',
  (amount) => {
    expect(transactionSchema.safeParse({ ...tx(), amount }).success).toBe(false);
  },
);
it('잘못된 날짜를 거부한다', () => {
  expect(transactionSchema.safeParse({ ...tx(), occurredOn: '2026-02-31' }).success).toBe(false);
});
it('자기 계좌로 이체할 수 없다', () => {
  expect(
    transactionSchema.safeParse({ ...tx({ kind: 'transfer' }), toAccountId: tx().accountId })
      .success,
  ).toBe(false);
});
