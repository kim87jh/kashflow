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
type RuleFields = Pick<BudgetRule, 'categoryId' | 'cap' | 'effectiveMonth' | 'scope'> &
  Partial<Pick<BudgetRule, 'capPercent'>>;
/** The rule that applies to a category in a month: a month-only rule beats the repeating one. */
export function resolveBudgetRule<R extends RuleFields>(
  rules: R[],
  categoryId: string,
  month: string,
): R | null {
  const candidates = rules.filter((r) => r.categoryId === categoryId);
  const override = candidates.find((r) => r.scope === 'month' && r.effectiveMonth === month);
  if (override) return override;
  return (
    candidates
      .filter((r) => r.scope === 'default' && r.effectiveMonth <= month)
      .toSorted((a, b) => b.effectiveMonth.localeCompare(a.effectiveMonth))[0] ?? null
  );
}
/** A percent limit is that share of the month's income, rounded to whole won. */
export function percentOf(incomeKrw: string, percent: string): string {
  return Decimal.max(0, new Decimal(incomeKrw)).mul(percent).div(100).toDecimalPlaces(0).toFixed(0);
}
export function resolveBudgetCap(
  rules: RuleFields[],
  categoryId: string,
  month: string,
  incomeKrw = '0',
): string | null {
  const rule = resolveBudgetRule(rules, categoryId, month);
  if (!rule) return null;
  if (rule.capPercent) return percentOf(incomeKrw, rule.capPercent);
  return rule.cap;
}
export type BudgetLevel = 'unset' | 'ok' | 'near' | 'reached' | 'over';
/** Bar geometry: the limit share and any overflow, both as % of the bar width. */
export function budgetBar(summary: BudgetSummary, nearRatio = 0.8) {
  if (summary.cap === null)
    return { level: 'unset' as BudgetLevel, fill: 0, overflow: 0, ratio: 0 };
  const cap = new Decimal(summary.cap),
    spent = Decimal.max(0, new Decimal(summary.spent));
  if (summary.status === 'over') {
    const scale = spent.isZero() ? new Decimal(1) : spent;
    const fill = cap.div(scale).mul(100).toNumber();
    return {
      level: 'over' as BudgetLevel,
      fill,
      overflow: 100 - fill,
      ratio: cap.isZero() ? Infinity : spent.div(cap).toNumber(),
    };
  }
  if (summary.status === 'reached')
    return { level: 'reached' as BudgetLevel, fill: 100, overflow: 0, ratio: 1 };
  const ratio = cap.isZero() ? 0 : spent.div(cap).toNumber();
  return {
    level: (ratio >= nearRatio ? 'near' : 'ok') as BudgetLevel,
    fill: Math.min(100, ratio * 100),
    overflow: 0,
    ratio,
  };
}
/** Month-only limits need setting again next month; flag both sides of that boundary. */
export function monthOnlyNotice(
  rules: RuleFields[],
  categoryId: string,
  month: string,
  previousMonth: string,
): 'this-month-only' | 'reset-needed' | null {
  const current = resolveBudgetRule(rules, categoryId, month);
  if (current?.scope === 'month') return 'this-month-only';
  if (current) return null;
  const previous = resolveBudgetRule(rules, categoryId, previousMonth);
  return previous?.scope === 'month' && (previous.cap !== null || !!previous.capPercent)
    ? 'reset-needed'
    : null;
}
