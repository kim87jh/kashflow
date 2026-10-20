import { Decimal } from '@/modules/ledger/money';
import type { BudgetSummary, BudgetRule } from './types';
export function summarizeBudget(cap: string | null, spent: string): BudgetSummary {
  if (cap === null) return { cap, spent, remaining: null, over: '0', status: 'unset' };
  const remaining = new Decimal(cap).minus(spent);
  return {
    cap,
    spent,
    remaining: remaining.toFixed(0),
    over: Decimal.max(0, remaining.neg()).toFixed(0),
    status: remaining.isNegative() ? 'over' : remaining.isZero() ? 'reached' : 'available',
  };
}
export function resolveBudgetCap(
  rules: Pick<BudgetRule, 'categoryId' | 'cap' | 'effectiveMonth' | 'scope'>[],
  categoryId: string,
  month: string,
): string | null {
  const candidates = rules.filter((r) => r.categoryId === categoryId);
  const override = candidates.find((r) => r.scope === 'month' && r.effectiveMonth === month);
  if (override) return override.cap;
  return (
    candidates
      .filter((r) => r.scope === 'default' && r.effectiveMonth <= month)
      .toSorted((a, b) => b.effectiveMonth.localeCompare(a.effectiveMonth))[0]?.cap ?? null
  );
}
