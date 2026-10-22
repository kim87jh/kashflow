'use client';
import { useMemo, useState } from 'react';
import { useLedger, useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw } from '@/modules/ledger/money';
import {
  monthOnlyNotice,
  resolveBudgetCap,
  resolveBudgetRule,
  summarizeBudget,
} from '../calculate';
import type { BudgetRule } from '../types';
import type { Category } from '@/modules/ledger/types';
import { CategorySettings } from '@/modules/ledger/ui/category-settings';
import { monthIncome, previousMonth, type MonthSource } from '@/modules/forecast/month';
import { BudgetBar, budgetLabel, budgetTone } from './budget-bar';
export function BudgetPanel({ month }: { month: string }) {
  const { data } = useWorkspace(),
    { snapshot } = useLedger(month);
  const [editing, setEditing] = useState<Category | null>(null);
  const rules = (data?.budgets ?? []) as BudgetRule[];
  const income = useMemo(
    () => (data && month ? monthIncome(data as unknown as MonthSource, month, data.today) : null),
    [data, month],
  );
  const categories =
    data?.categories.filter(
      (c) => c.kind === 'expense' && (!c.archived || snapshot?.totals.categorySpent[c.id]),
    ) ?? [];
  const prev = month ? previousMonth(month) : '';
  const notices = categories.map((c) => monthOnlyNotice(rules, c.id, month, prev));
  const unset = categories.filter(
    (c) => !c.archived && resolveBudgetRule(rules, c.id, month) === null,
  ).length;
  const resetNeeded = categories.filter((_, i) => notices[i] === 'reset-needed');
  const monthOnly = categories.filter((_, i) => notices[i] === 'this-month-only');
  return (
    <section className="card section-gap">
      <div className="card-head">
        <div>
          <h2>카테고리별 예산</h2>
          {income && (
            <p className="item-meta">
              월 수입 {formatKrw(income.totalKrw)} 기준 · 받은 수입 {formatKrw(income.receivedKrw)}
              {income.pendingKrw !== '0' ? ` + 받을 예정 ${formatKrw(income.pendingKrw)}` : ''}
            </p>
          )}
        </div>
        <span className="tag">한도 미설정 {unset}개</span>
      </div>
      <div className="card-body">
        {resetNeeded.length > 0 && (
          <p className="notice warning budget-reset" role="status">
            지난달에 ‘이번 달만’으로 정한 한도가 끝났어요. 이번 달 한도를 다시 설정해 주세요 ·{' '}
            {resetNeeded.map((c) => c.name).join(', ')}
          </p>
        )}
        {monthOnly.length > 0 && (
          <p className="notice budget-reset" role="status">
            {monthOnly.map((c) => c.name).join(', ')} 한도는 이번 달만 적용돼요. 다음 달에는 다시
            설정해야 해요.
          </p>
        )}
        {categories.map((c, i) => {
          const rule = resolveBudgetRule(rules, c.id, month);
          const summary = summarizeBudget(
            resolveBudgetCap(rules, c.id, month, income?.totalKrw),
            snapshot?.totals.categorySpent[c.id] ?? '0',
          );
          return (
            <div className="budget-row" key={c.id}>
              <div className="row between">
                <div>
                  <strong className="item-name">
                    {c.name}
                    {c.archived && <span className="muted"> (삭제됨)</span>}
                  </strong>
                  {c.essential && <span className="tag green tag-inline">필수</span>}
                  {notices[i] === 'this-month-only' && (
                    <span className="tag amber tag-inline">이번 달만</span>
                  )}
                  {notices[i] === 'reset-needed' && (
                    <span className="tag red tag-inline">재설정 필요</span>
                  )}
                  <div className="item-meta">
                    지출 {formatKrw(summary.spent)} · 한도{' '}
                    {summary.cap === null ? '미설정' : formatKrw(summary.cap)}
                    {rule?.capPercent ? ` (월 수입의 ${rule.capPercent}%)` : ''}
                  </div>
                </div>
                {!c.archived && (
                  <button
                    className="text-action"
                    aria-label={`${c.name} 카테고리 설정`}
                    onClick={() => setEditing(c)}
                  >
                    설정
                  </button>
                )}
              </div>
              {c.archived ? (
                <p className="budget-status muted">
                  삭제된 카테고리 · 기록된 지출만 집계해요. 카테고리 추가에서 새 이름으로 되살릴 수
                  있어요.
                </p>
              ) : (
                <>
                  <BudgetBar summary={summary} />
                  <p data-testid="budget-status" className={`budget-status ${budgetTone(summary)}`}>
                    {budgetLabel(summary)}
                  </p>
                </>
              )}
            </div>
          );
        })}
        {!categories.length && (
          <p className="muted">지출 카테고리를 추가하면 월 예산을 설정할 수 있어요.</p>
        )}
      </div>
      {editing && (
        <CategorySettings category={editing} month={month} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}
