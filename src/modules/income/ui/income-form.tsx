'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { CurrencyAmount, moneyValue, type MoneyValue } from '@/modules/fx/ui/currency-amount';
import { currentPlan, revisionContext } from '@/modules/schedules/expand';
import type { Transaction } from '@/modules/ledger/types';
import { nextMonthly } from '../dates';
import type { StoredSchedule } from '@/modules/schedules/types';

type Props = {
  onClose: () => void;
  /** An income already received (edit as a one-time income). */
  value?: Transaction;
  /** A monthly income (edit its amount, day, account or category from today). */
  schedule?: StoredSchedule;
};
/** 수입 추가: one-time (a date) or monthly (a day of the month). */
export function IncomeForm({ onClose, value, schedule }: Props) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation(),
    today = data?.today ?? '';
  const plan = schedule ? currentPlan(schedule.revisions, today) : undefined;
  const context = schedule ? revisionContext(schedule, schedule.revisions.at(-1)) : undefined;
  const [mode, setMode] = useState<'once' | 'month'>(schedule ? 'month' : 'once'),
    [money, setMoney] = useState<MoneyValue>(() => moneyValue(value ?? plan)),
    [categoryId, setCategoryId] = useState(value?.categoryId ?? context?.categoryId ?? ''),
    [accountId, setAccountId] = useState(
      value?.accountId ??
        context?.accountId ??
        data?.accounts.find((a) => !a.archived && a.kind === 'bank')?.id ??
        data?.accounts.find((a) => !a.archived)?.id ??
        '',
    ),
    [date, setDate] = useState(value?.occurredOn ?? today),
    [day, setDay] = useState(Number(plan?.firstOn.slice(8) ?? today.slice(8) ?? 1));
  const categories = (data?.categories ?? []).filter(
    (c) => c.kind === 'income' && (!c.archived || c.id === categoryId),
  );
  const firstOn = today ? nextMonthly(today, day) : '';
  const category = categories.find((c) => c.id === categoryId);
  return (
    <Modal
      title={value ? '수입 수정' : schedule ? '매월 수입 수정' : '수입 추가'}
      onClose={onClose}
    >
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const fx = {
            currency: money.currency,
            foreignAmount: money.currency ? money.foreignAmount : null,
            fxRate: money.currency ? money.fxRate : null,
            fxRateOn: money.currency ? money.fxRateOn : null,
          };
          const ok =
            mode === 'once'
              ? await run(
                  '/api/entries',
                  {
                    ...value,
                    id: value?.id,
                    kind: 'income',
                    amount: money.amount,
                    ...fx,
                    occurredOn: date,
                    accountId,
                    toAccountId: null,
                    paymentMethodId: null,
                    categoryId,
                    memo: value?.memo ?? null,
                    refundOfId: null,
                    refundReason: null,
                    occurrence: value?.occurrence ?? null,
                  },
                  value?.version,
                )
              : await run(
                  '/api/schedules',
                  {
                    schedule: {
                      id: schedule?.id,
                      name: schedule?.name ?? `${category?.name ?? '수입'} (매월 ${day}일)`,
                      kind: 'income',
                      accountId,
                      toAccountId: null,
                      categoryId,
                      paymentMethodId: null,
                    },
                    revision: {
                      effectiveFrom: today,
                      firstOn,
                      interval: 'month',
                      amount: money.amount,
                      status: 'active',
                      ...fx,
                    },
                    exceptions: schedule?.exceptions ?? [],
                  },
                  schedule?.version,
                );
          if (ok) {
            await refresh();
            onClose();
          }
        }}
      >
        {!value && !schedule && (
          <div className="segmented wide" role="radiogroup" aria-label="수입 방식">
            {(
              [
                ['once', '한 번 받는 수입'],
                ['month', '매월 받는 수입'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={mode === key}
                className={mode === key ? 'active' : ''}
                onClick={() => setMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === 'once' ? (
          <label>
            입금일
            <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        ) : (
          <div className="form-grid">
            <label>
              매월 입금일
              <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {Array.from({ length: 31 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1 === 31 ? '말일 (31일)' : `${i + 1}일`}
                  </option>
                ))}
              </select>
            </label>
            <p className="item-meta align-end">
              첫 입금 {firstOn}부터 매월 {day}일. 짧은 달은 그달 말일에 들어와요.
            </p>
          </div>
        )}
        {mode === 'once' && date > today && (
          <p className="notice">미래 날짜는 받을 예정 수입으로 등록되고, 입금 확인 후 반영돼요.</p>
        )}
        <CurrencyAmount
          label="금액"
          value={money}
          onChange={setMoney}
          date={mode === 'once' && date <= today ? date : today}
        />
        <fieldset className="category-field">
          <legend>카테고리</legend>
          <div className="category-choices">
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                className={`category-choice ${categoryId === c.id ? 'selected' : ''}`}
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
              >
                {c.name}
                {c.archived ? ' (삭제됨)' : ''}
              </button>
            ))}
          </div>
          {!categories.length && (
            <p className="muted">아래 수입 카테고리에서 먼저 카테고리를 추가해 주세요.</p>
          )}
        </fieldset>
        <label>
          입금 계좌
          <select required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">계좌 선택</option>
            {data?.accounts
              .filter((a) => !a.archived || a.id === accountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
        {schedule && <p className="item-meta">바꾼 내용은 오늘 이후 입금부터 적용돼요.</p>}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            취소
          </button>
          <button className="button primary" disabled={busy || !categoryId}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
