import type { Money, LocalDate } from '@/modules/ledger/types';
import type { ForecastItem } from '@/modules/forecast/types';
export type Debt = {
  id: string;
  name: string;
  principal: Money;
  originalPrincipal: Money | null;
  basisOn: LocalDate;
  accountId: string;
  categoryId: string;
  /** Credit card an installment purchase is billed to; its account is `accountId`. */
  paymentMethodId?: string | null;
  /** First installment date when it is not the first pay day after `basisOn` (card statements). */
  firstDueOn?: LocalDate | null;
  /**
   * Past installments are taken as paid at the calculated amount. Only differences are stored,
   * keyed by due date: a different amount, or `paid: false` for one that was not paid.
   */
  installments?: Record<LocalDate, InstallmentOverride> | null;
  version: number;
};
export type InstallmentOverride = { amount?: Money; paid?: boolean };
export type DebtTerms = {
  effectiveFrom: LocalDate;
  annualRatePct: string;
  monthlyPayment: Money;
  payDay: number;
};
export type DebtPayment = {
  id: string;
  transactionId: string;
  paidOn: LocalDate;
  principal: Money;
  interest: Money;
  fee: Money;
  kind: 'regular' | 'extra';
  scheduledOn: LocalDate | null;
};
export type StoredDebtPayment = DebtPayment & { debtId: string; version: number };
export type StoredDebt = Debt & { terms: DebtTerms[]; payments: StoredDebtPayment[] };
export type DebtInstallment = {
  scheduledOn: LocalDate;
  principal: Money;
  interest: Money;
  total: Money;
};
export type DebtProjection = {
  outstanding: Money;
  status: 'amortizing' | 'paid' | 'unpayable' | 'beyond_horizon';
  estimatedEndOn: LocalDate | null;
  items: ForecastItem[];
  schedule: DebtInstallment[];
};
