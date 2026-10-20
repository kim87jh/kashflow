'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw, sumMoney } from '@/modules/ledger/money';
import { projectDebt } from '../project';
import type { StoredDebt, StoredDebtPayment } from '../types';
export function PaymentForm({
  debt,
  value,
  onClose,
}: {
  debt: StoredDebt;
  value?: StoredDebtPayment;
  onClose: () => void;
}) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const projection = projectDebt(debt, debt.terms, debt.payments, data!.today),
    suggested = projection.schedule[0];
  const [kind, setKind] = useState(value?.kind ?? 'regular'),
    [principal, setPrincipal] = useState(value?.principal ?? suggested?.principal ?? '0'),
    [interest, setInterest] = useState(value?.interest ?? suggested?.interest ?? '0'),
    [fee, setFee] = useState(value?.fee ?? '0'),
    [date, setDate] = useState(value?.paidOn ?? data?.today ?? ''),
    [scheduled, setScheduled] = useState(
      value?.scheduledOn ?? projection.items[0]?.ref.scheduledOn ?? '',
    );
  const total = [principal, interest, fee].every((v) => /^\d+$/.test(v))
    ? formatKrw(sumMoney([principal, interest, fee]))
    : '금액을 확인해 주세요';
  const dates = Array.from(
    new Set([
      ...(value?.scheduledOn ? [value.scheduledOn] : []),
      ...projection.items.slice(0, 120).map((i) => i.ref.scheduledOn),
    ]),
  );
  return (
    <Modal title={value ? '상환 수정' : '상환 기록'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              `/api/debts/${debt.id}/payments`,
              {
                id: value?.id,
                paidOn: date,
                principal,
                interest,
                fee,
                kind,
                scheduledOn: kind === 'regular' ? scheduled : null,
              },
              value?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <p className="muted">{debt.name} · 실제 납부 내역을 확인해 주세요.</p>
        <label>
          상환 종류
          <select
            value={kind}
            onChange={(e) => {
              const next = e.target.value as 'regular' | 'extra';
              setKind(next);
              if (next === 'extra') setInterest('0');
            }}
          >
            <option value="regular">정기 상환</option>
            <option value="extra">추가 원금 상환</option>
          </select>
        </label>
        {kind === 'regular' && (
          <label>
            원래 상환 회차
            <select required value={scheduled} onChange={(e) => setScheduled(e.target.value)}>
              <option value="">회차 선택</option>
              {dates.map((d) => (
                <option value={d} key={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          실제 상환일
          <input
            required
            type="date"
            max={data?.today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          상환 원금
          <input
            required
            inputMode="numeric"
            pattern="[0-9]+"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
          />
        </label>
        <div className="form-grid">
          <label>
            실제 이자
            <input
              required
              readOnly={kind === 'extra'}
              inputMode="numeric"
              pattern="[0-9]+"
              value={interest}
              onChange={(e) => setInterest(e.target.value)}
            />
          </label>
          <label>
            수수료
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={fee}
              onChange={(e) => setFee(e.target.value)}
            />
          </label>
        </div>
        <div className="notice row between">
          <span>실제 납입액</span>
          <strong>{total}</strong>
        </div>
        <p className="muted">
          원금·이자·수수료 합계가 현금 지출로 저장됩니다. 예상 이자는 실제 은행 청구액과 다를 수
          있습니다.
        </p>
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
            {busy ? '저장 중…' : '상환 저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
