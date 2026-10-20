'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useLedger, useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw, Decimal } from '@/modules/ledger/money';
import { resolveBudgetCap, summarizeBudget } from '../calculate';
import type { BudgetRule } from '../types';
import type { Category } from '@/modules/ledger/types';
export function BudgetPanel({ month }: { month: string }) {
  const { data } = useWorkspace(),
    { snapshot } = useLedger(month);
  const [editing, setEditing] = useState<Category | null>(null);
  const rules = (data?.budgets ?? []) as BudgetRule[];
  const categories =
    data?.categories.filter(
      (c) => c.kind === 'expense' && (!c.archived || snapshot?.totals.categorySpent[c.id]),
    ) ?? [];
  const unset = categories.filter((c) => resolveBudgetCap(rules, c.id, month) === null).length;
  return (
    <section className="card section-gap">
      <div className="card-head">
        <h2>카테고리별 예산</h2>
        <span className="tag">한도 미설정 {unset}개</span>
      </div>
      <div className="card-body">
        {categories.map((c) => {
          const summary = summarizeBudget(
            resolveBudgetCap(rules, c.id, month),
            snapshot?.totals.categorySpent[c.id] ?? '0',
          );
          const percent =
            summary.cap && summary.cap !== '0'
              ? Math.min(
                  100,
                  Math.max(0, new Decimal(summary.spent).div(summary.cap).mul(100).toNumber()),
                )
              : summary.status === 'over'
                ? 100
                : 0;
          return (
            <div className="budget-row" key={c.id}>
              <div className="row between">
                <div>
                  <strong className="item-name">{c.name}</strong>
                  <div className="item-meta">
                    지출 {formatKrw(summary.spent)} · 한도{' '}
                    {summary.cap === null ? '미설정' : formatKrw(summary.cap)}
                  </div>
                </div>
                <button
                  className="text-action"
                  aria-label={`${c.name} 한도 설정`}
                  onClick={() => setEditing(c)}
                >
                  설정
                </button>
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${summary.status === 'over' ? 'over' : ''}`}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p
                data-testid="budget-status"
                className={`budget-status ${summary.status === 'over' ? 'negative' : 'positive'}`}
              >
                {summary.status === 'unset'
                  ? '한도를 설정해 보세요'
                  : summary.status === 'over'
                    ? `초과 ${formatKrw(summary.over)}`
                    : summary.status === 'reached'
                      ? '한도에 도달했어요'
                      : `남음 ${formatKrw(summary.remaining!)}`}
              </p>
            </div>
          );
        })}
        {!categories.length && (
          <p className="muted">지출 카테고리를 추가하면 월 예산을 설정할 수 있어요.</p>
        )}
      </div>
      {editing && (
        <BudgetForm
          category={editing}
          month={month}
          rules={rules}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
function BudgetForm({
  category,
  month,
  rules,
  onClose,
}: {
  category: Category;
  month: string;
  rules: BudgetRule[];
  onClose: () => void;
}) {
  const { refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const cap = resolveBudgetCap(rules, category.id, month);
  const [amount, setAmount] = useState(cap ?? ''),
    [unset, setUnset] = useState(false),
    [scope, setScope] = useState<'month' | 'default'>('month');
  const exact = rules.find(
      (r) => r.categoryId === category.id && r.effectiveMonth === month && r.scope === scope,
    ),
    override = rules.find(
      (r) => r.categoryId === category.id && r.effectiveMonth === month && r.scope === 'month',
    );
  return (
    <Modal title="월 예산 설정" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/budgets',
              { categoryId: category.id, cap: unset ? null : amount, effectiveMonth: month, scope },
              exact?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <p className="muted">
          {month} · {category.name}
        </p>
        <label>
          지출 한도
          <input
            disabled={unset}
            required={!unset}
            inputMode="numeric"
            pattern="[0-9]+"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
            }}
          />
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={unset} onChange={(e) => setUnset(e.target.checked)} />
          한도 미설정
        </label>
        <label>
          적용 범위
          <select value={scope} onChange={(e) => setScope(e.target.value as 'month' | 'default')}>
            <option value="month">이번 달만</option>
            <option value="default">이 달부터 기본 한도</option>
          </select>
        </label>
        <p className="muted">
          이번 달 설정이 기본 한도보다 우선합니다. 남은 금액은 다음 달로 이월되지 않습니다.
        </p>
        {override && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={async () => {
              if (
                await run(
                  '/api/budgets',
                  { categoryId: category.id, month },
                  override.version,
                  'DELETE',
                )
              ) {
                await refresh();
                onClose();
              }
            }}
          >
            이번 달 예외를 지우고 기본 한도 사용
          </button>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            취소
          </button>
          <button disabled={busy} className="button primary">
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
