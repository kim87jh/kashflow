'use client';
import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { formatKrw } from '../money';
import type { Category } from '../types';
import { useWorkspace } from './use-ledger';
import { percentOf, resolveBudgetRule } from '@/modules/budgets/calculate';
import type { BudgetRule } from '@/modules/budgets/types';
import { monthIncome, type MonthSource } from '@/modules/forecast/month';
type Scope = 'default' | 'month' | 'unset';
/** 카테고리 설정: name, essential/favorite flags, the monthly limit and deletion. */
export function CategorySettings({
  category,
  month,
  onClose,
}: {
  category: Category;
  month: string;
  onClose: () => void;
}) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const rules = (data?.budgets ?? []) as BudgetRule[];
  const rule = resolveBudgetRule(rules, category.id, month);
  const income = useMemo(
    () => (data ? monthIncome(data as unknown as MonthSource, month, data.today) : null),
    [data, month],
  );
  const [name, setName] = useState(category.name),
    [essential, setEssential] = useState(category.essential),
    [favorite, setFavorite] = useState(category.favorite),
    [mode, setMode] = useState<'amount' | 'percent'>(rule?.capPercent ? 'percent' : 'amount'),
    [value, setValue] = useState(rule?.capPercent ?? rule?.cap ?? ''),
    [scope, setScope] = useState<Scope>(
      !rule || (rule.cap === null && !rule.capPercent) ? 'unset' : rule.scope,
    ),
    [confirmDelete, setConfirmDelete] = useState(false);
  const linked = data?.transactions.filter((t) => t.categoryId === category.id).length ?? 0;
  const override = rules.find(
    (r) => r.categoryId === category.id && r.effectiveMonth === month && r.scope === 'month',
  );
  const cleaned = value.replace(/[,\s%원]/g, '');
  const preview =
    mode === 'percent' && cleaned && income && Number(cleaned) > 0
      ? percentOf(income.totalKrw, cleaned)
      : null;
  async function save() {
    const categoryChanged =
      name.trim() !== category.name ||
      essential !== category.essential ||
      favorite !== category.favorite;
    if (
      categoryChanged &&
      !(await run('/api/categories', { ...category, name, essential, favorite }, category.version))
    )
      return;
    if (category.kind === 'expense') {
      const unset = scope === 'unset';
      const ruleScope = unset ? 'default' : scope;
      const next = {
        cap: !unset && mode === 'amount' && cleaned ? cleaned : null,
        capPercent: !unset && mode === 'percent' && cleaned ? cleaned : null,
      };
      const currentlyUnset = !rule || (rule.cap === null && !rule.capPercent);
      const budgetChanged = unset
        ? !currentlyUnset || !!override
        : next.cap !== (rule?.cap ?? null) ||
          next.capPercent !== (rule?.capPercent ?? null) ||
          rule?.scope !== scope;
      if (budgetChanged) {
        const exact = rules.find(
          (r) =>
            r.categoryId === category.id && r.effectiveMonth === month && r.scope === ruleScope,
        );
        if (
          !(unset && !rule) &&
          !(await run(
            '/api/budgets',
            { categoryId: category.id, ...next, effectiveMonth: month, scope: ruleScope },
            exact?.version,
          ))
        )
          return;
        // A month-only limit would hide the repeating (or removed) limit this month.
        if (
          ruleScope === 'default' &&
          override &&
          !(await run(
            '/api/budgets',
            { categoryId: category.id, month },
            override.version,
            'DELETE',
          ))
        )
          return;
      }
    }
    await refresh();
    onClose();
  }
  if (confirmDelete)
    return (
      <Modal title="카테고리 삭제" onClose={() => setConfirmDelete(false)}>
        <p>
          <strong>‘{category.name}’</strong> 카테고리를 삭제할까요?
        </p>
        <p className="muted section-gap">
          {linked
            ? `이 카테고리로 기록된 ${linked}건은 지워지지 않고 ‘${category.name} (삭제됨)’으로 그대로 남아요. 다음에 카테고리를 추가할 때 새 이름을 붙여 되살릴 수 있어요.`
            : '연결된 기록이 없는 카테고리예요.'}
        </p>
        {error && (
          <p role="alert" className="notice error section-gap">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => setConfirmDelete(false)}
          >
            취소
          </button>
          <button
            className="button danger"
            disabled={busy}
            onClick={async () => {
              if (await run('/api/categories', { ...category, archived: true }, category.version)) {
                await refresh();
                onClose();
              }
            }}
          >
            삭제
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title="카테고리 설정" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="muted">
          {category.kind === 'expense' ? '지출' : '수입'} 카테고리 · {month}
        </p>
        <label>
          카테고리 이름
          <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="row category-flags">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={essential}
              onChange={(e) => setEssential(e.target.checked)}
            />
            필수 카테고리
          </label>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={favorite}
              onChange={(e) => setFavorite(e.target.checked)}
            />
            즐겨찾기
          </label>
        </div>
        {category.kind === 'expense' && (
          <>
            <fieldset className="limit-field">
              <legend>지출 한도</legend>
              <div className="limit-row">
                <span className="limit-prefix">월 수입에</span>
                <input
                  aria-label="지출 한도"
                  disabled={scope === 'unset'}
                  required={scope !== 'unset'}
                  inputMode="decimal"
                  placeholder={
                    scope === 'unset' ? '한도 없음' : mode === 'percent' ? '예: 15' : '예: 300000'
                  }
                  value={scope === 'unset' ? '' : value}
                  onChange={(e) => setValue(e.target.value)}
                  pattern={mode === 'percent' ? '[0-9]{1,3}([.][0-9]{1,2})?%?' : '[0-9,]*'}
                />
                <div className="segmented" role="radiogroup" aria-label="한도 단위">
                  {(['amount', 'percent'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={scope === 'unset'}
                      role="radio"
                      aria-checked={mode === m}
                      className={mode === m ? 'active' : ''}
                      onClick={() => setMode(m)}
                    >
                      {m === 'amount' ? '원' : '%'}
                    </button>
                  ))}
                </div>
              </div>
              <p className="muted limit-help">
                {scope === 'unset'
                  ? '한도 없이 지출만 집계해요.'
                  : mode === 'percent'
                    ? preview
                      ? `이번 달 수입 ${formatKrw(income!.totalKrw)}의 ${cleaned}% = ${formatKrw(preview)}`
                      : `월 수입(받은 수입 + 받을 예정 수입) ${income ? formatKrw(income.totalKrw) : ''} 기준으로 자동 계산해요.`
                    : '이번 달 지출 한도 금액을 입력해 주세요.'}
              </p>
            </fieldset>
            <fieldset className="limit-field">
              <legend>적용 범위</legend>
              <label className="radio-label">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === 'default'}
                  onChange={() => setScope('default')}
                />
                <span>
                  <strong>이번 달부터 매월 반복</strong>
                  <small>다음에 바꿀 때까지 매달 같은 한도를 써요.</small>
                </span>
              </label>
              <label className="radio-label">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === 'month'}
                  onChange={() => setScope('month')}
                />
                <span>
                  <strong>이번 달만</strong>
                  <small>이번 달에만 적용돼요. 다음 달에는 다시 설정해야 해요.</small>
                </span>
              </label>
              <label className="radio-label">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === 'unset'}
                  onChange={() => setScope('unset')}
                />
                <span>
                  <strong>한도 미설정</strong>
                  <small>이번 달부터 한도 없이 지출만 집계해요.</small>
                </span>
              </label>
            </fieldset>
            <p className="muted">남은 한도는 다음 달로 이월되지 않아요.</p>
          </>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary negative category-delete"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={14} />
            삭제
          </button>
          <button type="button" className="button secondary" onClick={onClose}>
            닫기
          </button>
          <button disabled={busy} className="button primary">
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
