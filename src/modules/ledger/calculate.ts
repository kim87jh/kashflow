import type { CashAccount, Transaction, LedgerTotals, PaymentMethod } from './types';
import { Decimal } from './money';
import { cardBills, isDeferred } from '@/modules/cards/billing';
export function accountBalances(
  accounts: CashAccount[],
  transactions: Transaction[],
  today: string,
  methods: PaymentMethod[] = [],
): Record<string, string> {
  const balances: Record<string, string> = {};
  // Credit card purchases leave the account on the card's pay day, not on the purchase date.
  const bills = cardBills(methods, transactions);
  for (const account of accounts) {
    let balance = new Decimal(account.openedOn <= today ? account.openingBalance : '0');
    for (const bill of bills)
      if (bill.accountId === account.id && bill.billOn >= account.openedOn && bill.billOn <= today)
        balance = balance.minus(bill.amount);
    for (const tx of transactions) {
      if (tx.occurredOn < account.openedOn || tx.occurredOn > today) continue;
      if (isDeferred(tx, methods)) continue;
      if (tx.accountId === account.id)
        balance = balance.plus(
          new Decimal(tx.amount).mul(
            ['income', 'refund', 'investment_out'].includes(tx.kind) ? 1 : -1,
          ),
        );
      if (tx.kind === 'transfer' && tx.toAccountId === account.id)
        balance = balance.plus(tx.amount);
    }
    balances[account.id] = balance.toFixed(0);
  }
  return balances;
}
export function calculateLedger(
  accounts: CashAccount[],
  transactions: Transaction[],
  today: string,
  month: string,
  methods: PaymentMethod[] = [],
): LedgerTotals {
  const balances = accountBalances(accounts, transactions, today, methods);
  let income = new Decimal(0),
    expense = new Decimal(0);
  const categorySpent: Record<string, string> = {};
  for (const tx of transactions) {
    if (tx.occurredOn > today || !tx.occurredOn.startsWith(month + '-')) continue;
    if (tx.kind === 'income') income = income.plus(tx.amount);
    const direction = ['expense', 'debt_payment'].includes(tx.kind)
      ? 1
      : tx.kind === 'refund'
        ? -1
        : 0;
    if (direction) {
      const amount = new Decimal(tx.amount).mul(direction);
      expense = expense.plus(amount);
      if (tx.categoryId)
        categorySpent[tx.categoryId] = new Decimal(categorySpent[tx.categoryId] || 0)
          .plus(amount)
          .toFixed(0);
    }
  }
  return {
    cashKrw: Object.values(balances)
      .reduce((s, v) => s.plus(v), new Decimal(0))
      .toFixed(0),
    incomeKrw: income.toFixed(0),
    expenseKrw: expense.toFixed(0),
    categorySpent,
  };
}
