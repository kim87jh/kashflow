import type { Money } from '@/modules/ledger/types';
export type BudgetSummary = {
  cap: Money | null;
  spent: Money;
  remaining: Money | null;
  over: Money;
  status: 'unset' | 'available' | 'reached' | 'over';
};
export type BudgetRule = {
  id: string;
  categoryId: string;
  cap: Money | null;
  capPercent?: string | null;
  effectiveMonth: string;
  scope: 'month' | 'default';
  version: number;
};
