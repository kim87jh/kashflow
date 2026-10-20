import { describe, it, expect } from 'vitest';
import { calculateLedger } from '@/modules/ledger/calculate';
import { todayInZone } from '@/modules/ledger/dates';
import { account, tx, CATEGORY_ID } from '../support/ledger-fixtures';
describe('현금 원장', () => {
  it('지출을 현금과 당월 지출에 반영한다', () => {
    expect(calculateLedger([account()], [tx()], '2026-10-20', '2026-10')).toMatchObject({
      cashKrw: '90000',
      expenseKrw: '10000',
      categorySpent: { [CATEGORY_ID]: '10000' },
    });
  });
  it('시작 잔액 이전 거래는 지출 통계에만 반영한다', () => {
    expect(
      calculateLedger([account({ openedOn: '2026-10-21' })], [tx()], '2026-10-22', '2026-10'),
    ).toMatchObject({ cashKrw: '100000', expenseKrw: '10000' });
  });
  it('계좌 간 이체는 전체 현금과 지출을 바꾸지 않는다', () => {
    expect(
      calculateLedger(
        [account(), account({ id: 'b', openingBalance: '50000' })],
        [tx({ kind: 'transfer', amount: '100', toAccountId: 'b', categoryId: null })],
        '2026-10-20',
        '2026-10',
      ),
    ).toMatchObject({ cashKrw: '150000', expenseKrw: '0' });
  });
  it('환불은 받은 달의 지출을 줄이고 수입에 넣지 않는다', () => {
    expect(
      calculateLedger(
        [account()],
        [tx(), tx({ id: 'refund', kind: 'refund', amount: '2000' })],
        '2026-10-20',
        '2026-10',
      ),
    ).toMatchObject({ cashKrw: '92000', expenseKrw: '8000', incomeKrw: '0' });
  });
  it('투자 입금은 생활비 지출이 아니다', () => {
    expect(
      calculateLedger(
        [account()],
        [tx({ kind: 'investment_in', categoryId: null })],
        '2026-10-20',
        '2026-10',
      ),
    ).toMatchObject({ cashKrw: '90000', expenseKrw: '0' });
  });
  it('부채 상환 전체를 한 번 집계한다', () => {
    expect(
      calculateLedger([account()], [tx({ kind: 'debt_payment' })], '2026-10-20', '2026-10'),
    ).toMatchObject({ cashKrw: '90000', expenseKrw: '10000' });
  });
  it('미래의 실제 거래를 현재 잔액에 넣지 않는다', () => {
    expect(
      calculateLedger([account()], [tx({ occurredOn: '2026-11-01' })], '2026-10-20', '2026-10')
        .cashKrw,
    ).toBe('100000');
  });
  it('bigint 금액을 부동소수점으로 잃지 않는다', () => {
    expect(
      calculateLedger(
        [account({ openingBalance: '9007199254740993' })],
        [tx({ amount: '1' })],
        '2026-10-20',
        '2026-10',
      ).cashKrw,
    ).toBe('9007199254740992');
  });
  it('서울 시간대의 날짜로 월 경계를 구분한다', () => {
    expect(todayInZone(new Date('2026-10-31T15:00:00Z'), 'Asia/Seoul')).toBe('2026-11-01');
  });
});
