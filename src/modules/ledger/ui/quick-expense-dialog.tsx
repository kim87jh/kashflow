'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import type { Transaction, SavedEntry, TransactionKind } from '../types';
import { useWorkspace } from './use-ledger';
import { CurrencyAmount, moneyValue, type MoneyValue } from '@/modules/fx/ui/currency-amount';
export const kindLabels: Record<TransactionKind, string> = {
  expense: '지출',
  income: '수입',
  refund: '환불',
  transfer: '계좌 이체',
  debt_payment: '빚 상환',
  investment_in: '투자 계좌 입금',
  investment_out: '투자 계좌 출금',
};
export const methodKindLabels = { cash: '현금', check: '체크카드', credit: '신용카드' } as const;
export function QuickExpenseDialog({
  value,
  refundOf,
  initialKind = 'expense',
  onClose,
  onSaved,
}: {
  value?: Transaction;
  refundOf?: Transaction;
  initialKind?: TransactionKind;
  onClose: () => void;
  onSaved: (result: SavedEntry) => void;
}) {
  const { data } = useWorkspace(),
    { run, busy, error } = useMutation();
  const recent = data?.transactions.toSorted((a, b) => b.occurredOn.localeCompare(a.occurredOn))[0];
  const recentExpense = data?.transactions
    .toSorted((a, b) => b.occurredOn.localeCompare(a.occurredOn))
    .find((t) => t.kind === 'expense');
  const recentCategory = data?.categories.find(
    (c) => c.id === recentExpense?.categoryId && c.kind === 'expense' && !c.archived,
  );
  const [kind, setKind] = useState<TransactionKind>(
      refundOf ? 'refund' : (value?.kind ?? initialKind),
    ),
    [money, setMoney] = useState<MoneyValue>(() => moneyValue(value)),
    [categoryId, setCategoryId] = useState(
      value?.categoryId ??
        refundOf?.categoryId ??
        (initialKind === 'expense' ? recentCategory?.id : undefined) ??
        '',
    ),
    [methodId, setMethodId] = useState(value?.paymentMethodId ?? refundOf?.paymentMethodId ?? ''),
    [accountId, setAccountId] = useState(
      value?.accountId ??
        data?.accounts.find(
          (a) => !a.archived && a.id === (refundOf?.accountId ?? recent?.accountId),
        )?.id ??
        data?.accounts.find((a) => !a.archived)?.id ??
        '',
    ),
    [date, setDate] = useState(value?.occurredOn ?? data?.today ?? ''),
    [memo, setMemo] = useState(value?.memo ?? ''),
    [toAccountId, setToAccountId] = useState(value?.toAccountId ?? ''),
    [reason, setReason] = useState(value?.refundReason ?? '');
  const categories =
    data?.categories
      .filter(
        (c) =>
          (!c.archived || c.id === value?.categoryId) &&
          c.kind === (kind === 'income' ? 'income' : 'expense'),
      )
      .toSorted((a, b) => Number(b.favorite) - Number(a.favorite)) ?? [];
  const methods = (data?.paymentMethods ?? []).filter(
    (m) => !m.archived || m.id === value?.paymentMethodId,
  );
  const usesMethod = ['expense', 'refund'].includes(kind);
  const usesCurrency = ['expense', 'refund', 'income'].includes(kind);
  const method = usesMethod ? methods.find((m) => m.id === methodId) : undefined;
  const [unlink, setUnlink] = useState(false);
  useEffect(() => {
    if (!accountId) {
      const active = data?.accounts.filter((a) => !a.archived) ?? [];
      const next =
        active.find((a) => a.id === (refundOf?.accountId ?? recent?.accountId)) ?? active[0];
      if (next) setAccountId(next.id);
    }
  }, [accountId, data?.accounts, refundOf?.accountId, recent?.accountId]);
  useEffect(() => {
    if (
      !value &&
      !refundOf &&
      kind === 'expense' &&
      !categoryId &&
      recentCategory &&
      initialKind === 'expense'
    )
      setCategoryId(recentCategory.id);
  }, [value, refundOf, kind, categoryId, recentCategory, initialKind]);
  const needsCategory = ['income', 'expense', 'refund', 'debt_payment'].includes(kind);
  return (
    <Modal
      title={
        value
          ? '거래 수정'
          : refundOf
            ? '환불 추가'
            : initialKind === 'income'
              ? '수입 추가'
              : '지출 추가'
      }
      onClose={onClose}
    >
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await run<SavedEntry>(
            '/api/entries',
            {
              id: value?.id,
              kind,
              ...(usesCurrency ? money : moneyValue({ amount: money.amount })),
              occurredOn: date,
              accountId: method?.accountId ?? accountId,
              toAccountId: kind === 'transfer' ? toAccountId : null,
              paymentMethodId: method?.id ?? null,
              categoryId: needsCategory ? categoryId : null,
              memo: memo || null,
              refundOfId: refundOf?.id ?? value?.refundOfId ?? null,
              refundReason: reason || null,
              occurrence: unlink ? null : (value?.occurrence ?? null),
            },
            value?.version,
          );
          if (result) onSaved(result);
        }}
      >
        {usesCurrency ? (
          <CurrencyAmount value={money} onChange={setMoney} date={date} />
        ) : (
          <label>
            금액
            <input
              className="amount-input"
              required
              inputMode="numeric"
              pattern="[0-9]+"
              placeholder="0"
              value={money.amount}
              onChange={(e) => setMoney(moneyValue({ amount: e.target.value }))}
            />
          </label>
        )}
        {needsCategory && (
          <fieldset className="category-field">
            <legend>카테고리</legend>
            <div className="category-choices">
              {categories.map((c) => (
                <button
                  type="button"
                  className={`category-choice ${categoryId === c.id ? 'selected' : ''}`}
                  key={c.id}
                  aria-pressed={categoryId === c.id}
                  onClick={() => setCategoryId(c.id)}
                >
                  {c.name}
                  {c.archived ? ' (삭제됨)' : ''}
                </button>
              ))}
            </div>
            {!categories.length && (
              <p className="muted">
                {kind === 'income' ? '수입' : '지출'} 메뉴에서 카테고리를 먼저 추가해 주세요.
              </p>
            )}
          </fieldset>
        )}
        {usesMethod && methods.length > 0 && (
          <label>
            결제수단
            <select value={methodId} onChange={(e) => setMethodId(e.target.value)}>
              <option value="">계좌에서 바로 결제 · 이체</option>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {methodKindLabels[m.kind]} · {m.name}
                  {m.archived ? ' (보관됨)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {method?.kind === 'credit' && (
          <p className="notice">
            신용카드 지출은 오늘 예산에 잡히고, 통장에서는 카드 결제일({method.payDay}일)에 한꺼번에
            빠져요.
          </p>
        )}
        <div className="form-grid">
          <label>
            {kind === 'income' ? '입금 계좌' : method ? '연결 계좌' : '결제 계좌'}
            <select
              required
              disabled={!!method}
              value={method?.accountId ?? accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              <option value="">계좌 선택</option>
              {data?.accounts
                .filter((a) => !a.archived || a.id === value?.accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.debitLabel ? ` · ${a.debitLabel}` : ''}
                  </option>
                ))}
            </select>
          </label>
          <label>
            날짜
            <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        {!data?.accounts.length && (
          <Link className="notice" href="/accounts" onClick={onClose}>
            계좌 · 카드에서 첫 계좌를 등록해 주세요.
          </Link>
        )}
        <details className="inline-details" open={kind !== 'expense' || undefined}>
          <summary>메모 · 거래 종류</summary>
          <div className="form-stack">
            <label>
              거래 종류
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as TransactionKind);
                  setCategoryId('');
                }}
              >
                {Object.entries(kindLabels)
                  .filter(([k]) => k !== 'debt_payment')
                  .map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            {kind === 'transfer' && (
              <label>
                입금 계좌
                <select
                  required
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                >
                  <option value="">계좌 선택</option>
                  {data?.accounts
                    .filter((a) => !a.archived && a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              메모
              <textarea maxLength={1000} value={memo} onChange={(e) => setMemo(e.target.value)} />
            </label>
            {kind === 'refund' && (
              <label>
                환불 사유 (초과 환불 시 필수)
                <input value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
            )}
          </div>
        </details>
        {date > (data?.today ?? date) && (
          <p className="notice">
            미래 날짜는 예정 거래로 등록됩니다. 실제 현금과 지출에는 결제 확인 후 반영됩니다.
          </p>
        )}
        {value?.occurrence && (
          <label className="checkbox-label">
            <input type="checkbox" checked={unlink} onChange={(e) => setUnlink(e.target.checked)} />
            예정 회차 연결 해제 · {value.occurrence.scheduledOn}
          </label>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          {!value &&
            !refundOf &&
            kind === 'expense' &&
            recentCategory &&
            categoryId === recentCategory.id && (
              <button
                className="button secondary"
                disabled={busy}
                aria-label={`최근 카테고리 ${recentCategory.name}로 저장`}
              >
                최근 항목으로 저장
              </button>
            )}
          <button type="button" className="button secondary" onClick={onClose}>
            취소
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
