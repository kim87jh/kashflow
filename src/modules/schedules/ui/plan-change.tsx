'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { Decimal, formatKrw } from '@/modules/ledger/money';
import { CurrencyAmount, moneyValue, type MoneyValue } from '@/modules/fx/ui/currency-amount';
import { formatForeign, type ForeignCurrency } from '@/modules/fx/currency';
import { anchoredDate, currentPlan } from '../expand';
import { remainingValue } from '../plan';
import type { PlanChange, ScheduleRevision, StoredSchedule } from '../types';

export type PlanDraft = {
  changedOn: string;
  hasCharge: boolean;
  charge: MoneyValue;
  interval: 'month' | 'year';
  next: MoneyValue;
  firstOn: string;
  firstTouched: boolean;
};
/** A blank plan change; amounts start in the current plan's currency. */
export function emptyPlanDraft(today: string, currency?: ForeignCurrency | null): PlanDraft {
  const blank = () =>
    currency ? moneyValue({ currency, foreignAmount: '', amount: '' }) : moneyValue();
  return {
    changedOn: today,
    hasCharge: true,
    charge: blank(),
    interval: 'month',
    next: blank(),
    firstOn: anchoredDate(today, 1, 'month'),
    firstTouched: false,
  };
}
export function planPayload(d: PlanDraft): PlanChange {
  const price = (m: MoneyValue) => ({
    amount: m.amount,
    currency: m.currency,
    foreignAmount: m.currency ? m.foreignAmount : null,
    fxRate: m.currency ? m.fxRate : null,
    fxRateOn: m.currency ? m.fxRateOn : null,
  });
  return {
    changedOn: d.changedOn,
    charge: d.hasCharge ? price(d.charge) : null,
    next: { firstOn: d.firstOn, interval: d.interval, ...price(d.next) },
  };
}
export function PlanChangeFields({
  draft,
  onChange,
  previous,
}: {
  draft: PlanDraft;
  onChange: (next: PlanDraft) => void;
  previous?: ScheduleRevision;
}) {
  const set = (patch: Partial<PlanDraft>) => {
    const next = { ...draft, ...patch };
    if (!next.firstTouched) next.firstOn = anchoredDate(next.changedOn, 1, next.interval);
    onChange(next);
  };
  const left = remainingValue(previous, draft.changedOn);
  return (
    <div className="form-stack plan-change">
      <label>
        요금제 변경일
        <input
          required
          type="date"
          value={draft.changedOn}
          onChange={(e) => set({ changedOn: e.target.value })}
        />
      </label>
      {left && (
        <p className="notice">
          참고: 기존 {previous!.interval === 'year' ? '연' : '월'} 요금제({left.start}~{left.end})의
          남은 기간 {left.left}일 / {left.total}일 → 남은 가치 약 {formatKrw(left.value)}
          {previous!.currency && previous!.foreignAmount
            ? ` (${formatForeign(
                previous!.currency,
                new Decimal(previous!.foreignAmount).mul(left.left).div(left.total).toFixed(2),
              )})`
            : ''}
          . 서비스마다 차액 계산이 달라서, 실제 결제된 차액을 아래에 입력해 주세요.
        </p>
      )}
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={draft.hasCharge}
          onChange={(e) => set({ hasCharge: e.target.checked })}
        />
        변경일에 차액을 한 번 결제했어요
      </label>
      {draft.hasCharge && (
        <CurrencyAmount
          label="변경일 결제 차액"
          value={draft.charge}
          onChange={(charge) => onChange({ ...draft, charge })}
          date={draft.changedOn}
        />
      )}
      <div className="form-grid">
        <label>
          새 결제 주기
          <select
            value={draft.interval}
            onChange={(e) => set({ interval: e.target.value as 'month' | 'year' })}
          >
            <option value="month">매월</option>
            <option value="year">매년</option>
          </select>
        </label>
        <label>
          새 요금제 첫 결제일
          <input
            required
            type="date"
            min={draft.changedOn}
            value={draft.firstOn}
            onChange={(e) => onChange({ ...draft, firstOn: e.target.value, firstTouched: true })}
          />
        </label>
      </div>
      <CurrencyAmount
        label="새 요금제 금액"
        value={draft.next}
        onChange={(next) => onChange({ ...draft, next })}
        date={draft.firstOn}
      />
      <p className="item-meta">
        변경일 이후 기존 요금제의 결제는 사라지고, 새 요금제가 첫 결제일부터 같은 날짜에 반복돼요.
      </p>
    </div>
  );
}
export function PlanChangeDialog({
  schedule,
  onClose,
}: {
  schedule: StoredSchedule;
  onClose: () => void;
}) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const today = data?.today ?? '';
  const [draft, setDraft] = useState(() =>
    emptyPlanDraft(today, currentPlan(schedule.revisions, today)?.currency),
  );
  const previous = currentPlan(schedule.revisions, draft.changedOn);
  return (
    <Modal title="요금제 변경" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(`/api/schedules/${schedule.id}/plan`, planPayload(draft), schedule.version)
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <p className="muted">
          {schedule.name} · 업그레이드나 결제 주기 변경(예: 연 구독 → 월 구독)을 기록해요.
        </p>
        <PlanChangeFields draft={draft} onChange={setDraft} previous={previous} />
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
            {busy ? '저장 중…' : '요금제 변경 저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
