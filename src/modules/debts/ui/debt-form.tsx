'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import type { StoredDebt } from '../types';
export function DebtForm({ value, onClose }: { value?: StoredDebt; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation(),
    latest = value?.terms.at(-1);
  const [name, setName] = useState(value?.name ?? ''),
    [principal, setPrincipal] = useState(value?.principal ?? ''),
    [original, setOriginal] = useState(value?.originalPrincipal ?? ''),
    [basis, setBasis] = useState(value?.basisOn ?? data?.today ?? ''),
    [effective, setEffective] = useState(data?.today ?? ''),
    [rate, setRate] = useState(latest?.annualRatePct ?? '0'),
    [monthly, setMonthly] = useState(latest?.monthlyPayment ?? ''),
    [day, setDay] = useState(latest?.payDay ?? Number(data?.today.slice(8) ?? 1)),
    [account, setAccount] = useState(
      value?.accountId ?? data?.accounts.find((a) => !a.archived)?.id ?? '',
    ),
    [category, setCategory] = useState(
      value?.categoryId ??
        data?.categories.find((c) => c.kind === 'expense' && !c.archived)?.id ??
        '',
    );
  const locked = !!value?.payments.length;
  return (
    <Modal title={value ? '부채 · 할부 수정' : '부채 · 할부 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/debts',
              {
                debt: {
                  id: value?.id,
                  name,
                  principal,
                  originalPrincipal: original || null,
                  basisOn: basis,
                  accountId: account,
                  categoryId: category,
                },
                terms: {
                  effectiveFrom: value ? effective : basis,
                  annualRatePct: rate,
                  monthlyPayment: monthly,
                  payDay: day,
                },
              },
              value?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <label>
          부채 이름
          <input required maxLength={1000} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="form-grid">
          <label>
            등록 원금
            <input
              required
              readOnly={locked}
              inputMode="numeric"
              pattern="[0-9]+"
              value={principal}
              onChange={(e) => setPrincipal(e.target.value)}
            />
          </label>
          <label>
            원금 기준일
            <input
              required
              readOnly={locked}
              type="date"
              max={data?.today}
              value={basis}
              onChange={(e) => setBasis(e.target.value)}
            />
          </label>
        </div>
        <p className="muted">기준일의 상환 전 원금입니다. 실제 상환액만 이 잔액에서 차감합니다.</p>
        <div className="form-grid">
          <label>
            연 이율 (%)
            <input
              required
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
          <label>
            월 납입액
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
            />
          </label>
        </div>
        <label>
          매월 상환일
          <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {Array.from({ length: 31 }, (_, i) => (
              <option value={i + 1} key={i}>
                {i + 1}일
              </option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <label>
            상환 계좌
            <select required value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">선택</option>
              {data?.accounts
                .filter((a) => !a.archived || a.id === account)
                .map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            상환 카테고리
            <select required value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">선택</option>
              {data?.categories
                .filter((c) => c.kind === 'expense' && (!c.archived || c.id === category))
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label>
          최초 대출액 (선택)
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={original}
            onChange={(e) => setOriginal(e.target.value)}
          />
        </label>
        {value && (
          <label>
            변경 조건 적용일
            <input
              required
              type="date"
              min={data?.today}
              value={effective}
              onChange={(e) => setEffective(e.target.value)}
            />
          </label>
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
