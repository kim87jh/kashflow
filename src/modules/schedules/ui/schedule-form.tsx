'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { useMutation } from '@/lib/client-request';
import { methodKindLabels } from '@/modules/ledger/ui/quick-expense-dialog';
import { cashDate } from '@/modules/cards/billing';
import { CurrencyAmount, moneyValue, type MoneyValue } from '@/modules/fx/ui/currency-amount';
import { currentPlan, revisionContext } from '../expand';
import type { StoredSchedule, ScheduleRevision, Schedule } from '../types';
import { PlanChangeFields, emptyPlanDraft, planPayload } from './plan-change';
type Kind = Extract<Schedule['kind'], 'subscription' | 'expense'>;
const kindLabels: Record<Kind, string> = { subscription: '구독', expense: '정기 지출' };
const statusDateLabels = {
  active: '재개일',
  paused: '일시 정지일',
  cancelled: '종료일',
} as const;
/** 정기 납부 추가 · 수정: subscriptions and recurring expenses billed monthly or yearly. */
export function ScheduleForm({ value, onClose }: { value?: StoredSchedule; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation(),
    today = data?.today ?? '',
    last = value ? currentPlan(value.revisions, today) : undefined,
    context = value ? revisionContext(value, value.revisions.at(-1)) : null;
  const [name, setName] = useState(value?.name ?? ''),
    [kind, setKind] = useState<Kind>(context?.kind === 'expense' ? 'expense' : 'subscription'),
    [money, setMoney] = useState<MoneyValue>(() => moneyValue(last)),
    [interval, setInterval] = useState<ScheduleRevision['interval']>(
      last?.interval === 'year' ? 'year' : (last?.interval ?? 'month'),
    ),
    [first, setFirst] = useState(last?.firstOn ?? today),
    [effective, setEffective] = useState(today),
    [status, setStatus] = useState<ScheduleRevision['status']>(last?.status ?? 'active'),
    [methodId, setMethodId] = useState(context?.paymentMethodId ?? ''),
    [account, setAccount] = useState(
      context?.accountId ?? data?.accounts.find((a) => !a.archived)?.id ?? '',
    ),
    [category, setCategory] = useState(
      context?.categoryId ??
        data?.categories.find((c) => !c.archived && c.kind === 'expense')?.id ??
        '',
    ),
    [changed, setChanged] = useState(false),
    [plan, setPlan] = useState(() => emptyPlanDraft(today));
  const cards = (data?.paymentMethods ?? []).filter(
    (m) => m.kind !== 'cash' && (!m.archived || m.id === context?.paymentMethodId),
  );
  const method = cards.find((m) => m.id === methodId);
  const accountId = method?.accountId ?? account;
  const draftRevision: ScheduleRevision = {
    effectiveFrom: first,
    firstOn: first,
    interval,
    status: 'active',
    ...money,
  };
  // Editing: what changed decides whether a date is asked for, and what it is called.
  const statusChanged = !!last && status !== last.status;
  const termsChanged =
    !!last &&
    !!context &&
    (money.amount !== last.amount ||
      (money.currency ?? null) !== (last.currency ?? null) ||
      (money.foreignAmount ?? null) !== (last.foreignAmount ?? null) ||
      interval !== last.interval ||
      first !== last.firstOn ||
      kind !== context.kind ||
      accountId !== context.accountId ||
      category !== (context.categoryId ?? '') ||
      (method?.id ?? null) !== (context.paymentMethodId ?? null));
  const needsDate = statusChanged || termsChanged;
  const dateLabel = statusChanged ? statusDateLabels[status] : '변경 적용일';
  return (
    <Modal title={value ? '정기 납부 수정' : '정기 납부 추가'} onClose={onClose}>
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
                accountId,
                categoryId: category,
                toAccountId: null,
                paymentMethodId: method?.id ?? null,
              },
              revision:
                value && !needsDate
                  ? null
                  : {
                      effectiveFrom: value ? effective : today,
                      firstOn: first,
                      interval,
                      amount: money.amount,
                      status,
                      currency: money.currency,
                      foreignAmount: money.currency ? money.foreignAmount : null,
                      fxRate: money.currency ? money.fxRate : null,
                      fxRateOn: money.currency ? money.fxRateOn : null,
                    },
              exceptions: value?.exceptions ?? [],
              planChange: !value && changed ? planPayload(plan) : null,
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
          정기 납부 이름
          <input
            required
            maxLength={1000}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 넷플릭스, 관리비, 보험료"
          />
        </label>
        <div className="segmented wide" role="radiogroup" aria-label="거래 종류">
          {(Object.keys(kindLabels) as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              className={kind === k ? 'active' : ''}
              onClick={() => setKind(k)}
            >
              {kindLabels[k]}
            </button>
          ))}
        </div>
        <p className="item-meta">
          구독은 서비스 이용료(넷플릭스, 클라우드 등), 정기 지출은 관리비·보험료·학원비처럼 매번
          나가는 고정비예요.
        </p>
        <CurrencyAmount
          label="청구 금액"
          value={money}
          onChange={setMoney}
          date={first > today ? today : first}
        />
        <div className="form-grid">
          <label>
            결제 주기
            <select
              value={interval}
              onChange={(e) => setInterval(e.target.value as ScheduleRevision['interval'])}
            >
              <option value="month">매월</option>
              <option value="year">매년</option>
              {last?.interval === 'once' && <option value="once">한 번 (예전 일정)</option>}
            </select>
          </label>
          <label>
            {value ? '결제 기준일' : '첫 결제일'}
            <input required type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
        </div>
        <label>
          결제 수단
          <select value={methodId} onChange={(e) => setMethodId(e.target.value)}>
            <option value="">계좌에서 직접 · 자동이체</option>
            {cards.map((m) => (
              <option key={m.id} value={m.id}>
                {methodKindLabels[m.kind]} · {m.name}
                {m.archived ? ' (보관됨)' : ''}
              </option>
            ))}
          </select>
        </label>
        {method?.kind === 'credit' && (
          <p className="notice">
            {method.name}로 결제하면 지출은 결제일에 잡히고, 통장에서는 카드 결제일({method.payDay}
            일)에 빠져요. 예: {first} 결제 → {cashDate(first, method)} 출금.
          </p>
        )}
        <div className="form-grid">
          <label>
            {method ? '카드 대금 출금 계좌' : '결제 계좌'}
            <select
              required
              disabled={!!method}
              value={accountId}
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="">선택</option>
              {data?.accounts
                .filter((a) => !a.archived || a.id === accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            카테고리
            <select required value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">선택</option>
              {data?.categories
                .filter((c) => (!c.archived || c.id === category) && c.kind === 'expense')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {value && (
          <label>
            정기 납부 상태
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ScheduleRevision['status'])}
            >
              <option value="active">활성</option>
              <option value="paused">일시 정지</option>
              <option value="cancelled">종료</option>
            </select>
          </label>
        )}
        {value && needsDate && (
          <label className="changed-terms">
            {dateLabel}
            <input
              required
              type="date"
              min={today}
              value={effective}
              onChange={(e) => setEffective(e.target.value)}
            />
            <span className="item-meta">
              {statusChanged && status !== 'active'
                ? `${effective}부터는 결제가 잡히지 않아요. 그 전 결제는 그대로 남아요.`
                : statusChanged
                  ? `${effective} 이후 결제일부터 다시 결제가 잡혀요.`
                  : `${effective} 이후 결제부터 바꾼 내용이 적용돼요. 지난 결제는 그대로예요.`}
            </span>
          </label>
        )}
        {!value && interval !== 'once' && (
          <>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={changed}
                onChange={(e) => {
                  setChanged(e.target.checked);
                  if (e.target.checked) setPlan(emptyPlanDraft(today, money.currency));
                }}
              />
              중간에 요금제를 바꿨어요 (업그레이드 · 연 구독 → 월 구독 등)
            </label>
            {changed && (
              <PlanChangeFields draft={plan} onChange={setPlan} previous={draftRevision} />
            )}
          </>
        )}
        <p className="muted">
          실제 결제는 결제 확인 후 기록됩니다.
          {value && ' 요금제를 바꿨다면 카드의 ‘요금제 변경’을 이용해 주세요.'}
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
