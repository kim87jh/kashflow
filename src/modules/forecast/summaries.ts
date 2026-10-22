import { Decimal, sumMoney } from '@/modules/ledger/money';
import { monthlyEquivalent } from '@/modules/schedules/expand';
import { projectDebt } from '@/modules/debts/project';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { StoredDebt } from '@/modules/debts/types';
export type CategoryShare = { categoryId: string | null; count: number; monthlyKrw: string };
function currentRevision(s: StoredSchedule, today: string) {
  const sorted = s.revisions.toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return sorted.filter((r) => r.effectiveFrom <= today).at(-1) ?? sorted[0];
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
    const p = projectDebt(d, d.terms, d.payments, today);
    if (p.status === 'paid') return [];
    const terms = d.terms
      .toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      .filter((t) => t.effectiveFrom <= today);
    const current = terms.at(-1) ?? d.terms[0];
    return [
      {
        categoryId: d.categoryId,
        outstandingKrw: p.outstanding,
        monthlyKrw: current?.monthlyPayment ?? '0',
      },
    ];
  });
  const groups = byCategory(rows);
  return {
    count: rows.length,
    outstandingKrw: sumMoney(rows.map((r) => r.outstandingKrw)),
    monthlyKrw: sumMoney(rows.map((r) => r.monthlyKrw)),
    byCategory: groups.map((g) => ({
      ...g,
      outstandingKrw: sumMoney(
        rows.filter((r) => r.categoryId === g.categoryId).map((r) => r.outstandingKrw),
      ),
    })),
  };
}
