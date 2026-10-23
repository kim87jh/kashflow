import { Decimal, sumMoney } from '@/modules/ledger/money';
import { currentPlan, monthlyEquivalent } from '@/modules/schedules/expand';
import { projectStoredDebt } from '@/modules/debts/history';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { StoredDebt } from '@/modules/debts/types';
export type CategoryShare = { categoryId: string | null; count: number; monthlyKrw: string };
function currentRevision(s: StoredSchedule, today: string) {
  return currentPlan(s.revisions, today);
}
function byCategory(rows: { categoryId: string | null; monthlyKrw: string }[]): CategoryShare[] {
  const groups = new Map<string | null, CategoryShare>();
  for (const r of rows) {
    const g = groups.get(r.categoryId) ?? { categoryId: r.categoryId, count: 0, monthlyKrw: '0' };
    g.count += 1;
    g.monthlyKrw = new Decimal(g.monthlyKrw).plus(r.monthlyKrw).toFixed(0);
    groups.set(r.categoryId, g);
  }
  return [...groups.values()].toSorted((a, b) => new Decimal(b.monthlyKrw).cmp(a.monthlyKrw));
}
/** Active recurring outflows: subscriptions and recurring expenses, at their monthly equivalent. */
export function subscriptionSummary(schedules: StoredSchedule[], today: string) {
  const rows = schedules.flatMap((s) => {
    const r = currentRevision(s, today);
    if (!r || r.status !== 'active' || r.interval === 'once') return [];
    const kind = r.kind ?? s.kind;
    if (kind !== 'subscription' && kind !== 'expense') return [];
    return [
      {
        id: s.id,
        kind,
        categoryId: (r.categoryId === undefined ? s.categoryId : r.categoryId) ?? null,
        monthlyKrw: monthlyEquivalent(r.amount, r.interval)!,
      },
    ];
  });
  const subs = rows.filter((r) => r.kind === 'subscription'),
    recurring = rows.filter((r) => r.kind === 'expense');
  return {
    subscriptionCount: subs.length,
    subscriptionMonthlyKrw: sumMoney(subs.map((r) => r.monthlyKrw)),
    recurringCount: recurring.length,
    recurringMonthlyKrw: sumMoney(recurring.map((r) => r.monthlyKrw)),
    byCategory: byCategory(rows),
  };
}
/** Debts and installments that are not paid off yet. */
export function debtSummary(debts: StoredDebt[], today: string) {
  const rows = debts.flatMap((d) => {
    const p = projectStoredDebt(d, today);
    if (p.status === 'paid') return [];
    const terms = d.terms
      .toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      .filter((t) => t.effectiveFrom <= today);
    const current = terms.at(-1) ?? d.terms[0];
    const basis = d.originalPrincipal ?? d.principal;
    return [
      {
        categoryId: d.categoryId,
        outstandingKrw: p.outstanding,
        monthlyKrw: current?.monthlyPayment ?? '0',
        // 갚은 원금 = 원금(최초 대출액이 있으면 그 금액) − 남은 원금
        paidKrw: Decimal.max(0, new Decimal(basis).minus(p.outstanding)).toFixed(0),
      },
    ];
  });
  const groups = byCategory(rows);
  return {
    count: rows.length,
    outstandingKrw: sumMoney(rows.map((r) => r.outstandingKrw)),
    monthlyKrw: sumMoney(rows.map((r) => r.monthlyKrw)),
    byCategory: groups.map((g) => {
      const mine = rows.filter((r) => r.categoryId === g.categoryId);
      return {
        ...g,
        outstandingKrw: sumMoney(mine.map((r) => r.outstandingKrw)),
        paidKrw: sumMoney(mine.map((r) => r.paidKrw)),
      };
    }),
  };
}
