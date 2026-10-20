import type { CashAccount, Transaction } from '@/modules/ledger/types';
export const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001',
  CATEGORY_ID = '00000000-0000-4000-8000-000000000002';
export function account(overrides: Partial<CashAccount> = {}): CashAccount {
  return {
    id: ACCOUNT_ID,
    name: '생활비',
    kind: 'bank',
    openingBalance: '100000',
    openedOn: '2026-10-01',
    debitLabel: null,
    archived: false,
    version: 1,
    ...overrides,
  };
}
export function tx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: '00000000-0000-4000-8000-000000000003',
    kind: 'expense',
    amount: '10000',
    occurredOn: '2026-10-20',
    accountId: ACCOUNT_ID,
    toAccountId: null,
    categoryId: CATEGORY_ID,
    memo: null,
    refundOfId: null,
    refundReason: null,
    occurrence: null,
    version: 1,
    ...overrides,
  };
}
