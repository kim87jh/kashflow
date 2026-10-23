export type Money = string;
export type LocalDate = string;
export type Month = string;
export type OccurrenceRef = {
  source: 'schedule' | 'debt';
  sourceId: string;
  scheduledOn: LocalDate;
};
export type TransactionKind =
  | 'income'
  | 'expense'
  | 'refund'
  | 'transfer'
  | 'debt_payment'
  | 'investment_in'
  | 'investment_out';
export interface CashAccount {
  id: string;
  name: string;
  kind: 'cash' | 'bank';
  openingBalance: Money;
  openedOn: LocalDate;
  debitLabel: string | null;
  archived: boolean;
  version: number;
}
export interface Category {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  favorite: boolean;
  essential: boolean;
  archived: boolean;
  version: number;
}
export interface PaymentMethod {
  id: string;
  name: string;
  kind: 'cash' | 'check' | 'credit';
  accountId: string;
  closingDay: number | null;
  payDay: number | null;
  archived: boolean;
  version: number;
}
export interface Transaction {
  id: string;
  kind: TransactionKind;
  amount: Money;
  occurredOn: LocalDate;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  memo: string | null;
  refundOfId: string | null;
  refundReason: string | null;
  occurrence: OccurrenceRef | null;
  paymentMethodId?: string | null;
  /** Original currency when paid in USD/JPY/EUR; `amount` is always the KRW charged. */
  currency?: 'USD' | 'JPY' | 'EUR' | null;
  foreignAmount?: string | null;
  fxRate?: string | null;
  fxRateOn?: LocalDate | null;
  version: number;
}
export type TransactionInput = Omit<Transaction, 'id' | 'version'> & { id?: string };
export type CashAccountInput = Omit<CashAccount, 'id' | 'version'> & { id?: string };
export type CategoryInput = Omit<Category, 'id' | 'version'> & { id?: string };
export type PaymentMethodInput = Omit<PaymentMethod, 'id' | 'version'> & { id?: string };
export interface MutationMeta {
  key: string;
  expectedVersion?: number;
}
export interface LedgerTotals {
  cashKrw: Money;
  incomeKrw: Money;
  expenseKrw: Money;
  categorySpent: Record<string, Money>;
}
export interface LedgerSnapshot {
  accounts: CashAccount[];
  paymentMethods?: PaymentMethod[];
  categories: Category[];
  transactions: Transaction[];
  totals: LedgerTotals;
}
export type SavedEntry =
  | { kind: 'actual'; transaction: Transaction }
  | { kind: 'scheduled'; scheduleId: string };
