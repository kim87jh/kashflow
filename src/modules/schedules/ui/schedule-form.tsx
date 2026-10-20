'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { useMutation } from '@/lib/client-request';
import { revisionContext } from '../expand';
import type { StoredSchedule, ScheduleRevision, Schedule } from '../types';
export function ScheduleForm({ value, onClose }: { value?: StoredSchedule; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation(),
    last = value?.revisions.at(-1),
    context = value ? revisionContext(value, last) : null;
  const [name, setName] = useState(value?.name ?? ''),
    [kind, setKind] = useState<Schedule['kind']>(context?.kind ?? 'subscription'),
    [amount, setAmount] = useState(last?.amount ?? ''),
    [interval, setInterval] = useState<ScheduleRevision['interval']>(last?.interval ?? 'month'),
    [first, setFirst] = useState(last?.firstOn ?? data?.today ?? ''),
    [effective, setEffective] = useState(data?.today ?? ''),
    [status, setStatus] = useState(last?.status ?? 'active'),
    [account, setAccount] = useState(
      context?.accountId ?? data?.accounts.find((a) => !a.archived)?.id ?? '',
    ),
    [category, setCategory] = useState(
      context?.categoryId ??
        data?.categories.find((c) => !c.archived && c.kind === 'expense')?.id ??
        '',
    ),
    [toAccount, setToAccount] = useState(context?.toAccountId ?? '');
  return (
    <Modal title={value ? '일정 수정' : '일정 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await run(
            '/api/schedules',
            {
              schedule: {
                id: value?.id,
                name,
                kind,
                accountId: account,
                categoryId: ['subscription', 'expense', 'income', 'refund'].includes(kind)
                  ? category
                  : null,
                toAccountId: kind === 'transfer' ? toAccount : null,
              },
              revision: { effectiveFrom: effective, firstOn: first, interval, amount, status },
              exceptions: value?.exceptions ?? [],
            },
            value?.version,
          );
          if (result) {
            await refresh();
            onClose();
          }
        }}
      >
        <label>
          일정 이름
          <input
            required
            maxLength={1000}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 음악 스트리밍"
          />
        </label>
        <div className="form-grid">
          <label>
            청구 금액
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            결제 주기
            <select
              value={interval}
              onChange={(e) => setInterval(e.target.value as ScheduleRevision['interval'])}
            >
              <option value="month">매월</option>
              <option value="year">매년</option>
              <option value="once">한 번</option>
            </select>
          </label>
        </div>
        <label>
          첫 결제일
          <input required type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
        </label>
        <div className="form-grid">
          <label>
            결제 계좌
            <select required value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">선택</option>
              {data?.accounts
                .filter((a) => !a.archived || a.id === account)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            카테고리
            <select
              required={['subscription', 'expense', 'income', 'refund'].includes(kind)}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">선택</option>
              {data?.categories
                .filter((c) => !c.archived && c.kind === (kind === 'income' ? 'income' : 'expense'))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <details className="inline-details" open={!!value || undefined}>
          <summary>거래 종류 · 적용일 · 상태</summary>
          <div className="form-stack">
            <label>
              거래 종류
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Schedule['kind']);
                  setCategory('');
                }}
              >
                <option value="subscription">구독</option>
                <option value="expense">정기 지출</option>
                <option value="income">정기 수입</option>
                <option value="refund">예정 환불</option>
                <option value="transfer">계좌 이체</option>
                <option value="investment_in">투자 계좌 입금</option>
                <option value="investment_out">투자 계좌 출금</option>
              </select>
            </label>
            {kind === 'transfer' && (
              <label>
                입금 계좌
                <select required value={toAccount} onChange={(e) => setToAccount(e.target.value)}>
                  <option value="">선택</option>
                  {data?.accounts
                    .filter((a) => !a.archived && a.id !== account)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              조건 적용일
              <input
                required
                type="date"
                min={value ? data?.today : undefined}
                value={effective}
                onChange={(e) => setEffective(e.target.value)}
              />
            </label>
            <label>
              일정 상태
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ScheduleRevision['status'])}
              >
                <option value="active">활성</option>
                <option value="paused">일시 중지</option>
                <option value="cancelled">종료</option>
              </select>
            </label>
          </div>
        </details>
        <p className="muted">
          실제 결제는 결제 확인 후 기록됩니다. 조건 변경은 적용일 이후 미결제 회차에 반영됩니다.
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
          <button className="button primary" disabled={busy}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
