'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import type { CashAccount } from '../types';
import { useWorkspace } from './use-ledger';
export function AccountForm({ value, onClose }: { value?: CashAccount; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const [name, setName] = useState(value?.name ?? ''),
    [amount, setAmount] = useState(value?.openingBalance ?? '0'),
    [date, setDate] = useState(value?.openedOn ?? data?.today ?? ''),
    [kind, setKind] = useState(value?.kind ?? 'bank'),
    [label, setLabel] = useState(value?.debitLabel ?? ''),
    [archived, setArchived] = useState(value?.archived ?? false);
  return (
    <Modal title={value ? '계좌 수정' : '계좌 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/accounts',
              {
                id: value?.id,
                name,
                kind,
                openingBalance: amount,
                openedOn: date,
                debitLabel: label || null,
                archived,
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
          계좌 이름
          <input
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 생활비 통장"
          />
        </label>
        <div className="form-grid">
          <label>
            계좌 종류
            <select value={kind} onChange={(e) => setKind(e.target.value as 'cash' | 'bank')}>
              <option value="bank">은행 계좌</option>
              <option value="cash">현금</option>
            </select>
          </label>
          <label>
            시작 잔액
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        </div>
        <label>
          잔액 기준일
          <input
            type="date"
            required
            max={data?.today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <p className="muted">기준일의 시작 잔액에 이후 거래가 반영됩니다.</p>
        <label>
          체크카드 이름 (선택)
          <input value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        {value && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            계좌 보관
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
