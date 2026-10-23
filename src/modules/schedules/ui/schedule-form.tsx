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
const cardKinds: Schedule['kind'][] = ['subscription', 'expense'];
export function ScheduleForm({ value, onClose }: { value?: StoredSchedule; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation(),
    today = data?.today ?? '',
    last = value ? currentPlan(value.revisions, today) : undefined,
    context = value ? revisionContext(value, value.revisions.at(-1)) : null;
  const [name, setName] = useState(value?.name ?? ''),
    [kind, setKind] = useState<Schedule['kind']>(context?.kind ?? 'subscription'),
    [money, setMoney] = useState<MoneyValue>(() => moneyValue(last)),
    [interval, setInterval] = useState<ScheduleRevision['interval']>(last?.interval ?? 'month'),
    [first, setFirst] = useState(last?.firstOn ?? today),
    [effective, setEffective] = useState(today),
    [status, setStatus] = useState(last?.status ?? 'active'),
    [methodId, setMethodId] = useState(context?.paymentMethodId ?? ''),
    [account, setAccount] = useState(
      context?.accountId ?? data?.accounts.find((a) => !a.archived)?.id ?? '',
    ),
    [category, setCategory] = useState(
      context?.categoryId ??
        data?.categories.find((c) => !c.archived && c.kind === 'expense')?.id ??
        '',
    ),
    [toAccount, setToAccount] = useState(context?.toAccountId ?? ''),
    [changed, setChanged] = useState(false),
    [plan, setPlan] = useState(() => emptyPlanDraft(today));
  const usesCard = cardKinds.includes(kind);
  const cards = (data?.paymentMethods ?? []).filter(
    (m) => m.kind !== 'cash' && (!m.archived || m.id === context?.paymentMethodId),
  );
  const method = usesCard ? cards.find((m) => m.id === methodId) : undefined;
  const usesCurrency = ['subscription', 'expense', 'income', 'refund'].includes(kind);
  const price = usesCurrency ? money : moneyValue({ amount: money.amount });
  const draftRevision: ScheduleRevision = {
    effectiveFrom: first,
    firstOn: first,
    interval,
    status: 'active',
    ...price,
  };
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
                accountId: method?.accountId ?? account,
                categoryId: ['subscription', 'expense', 'income', 'refund'].includes(kind)
                  ? category
                  : null,
                toAccountId: kind === 'transfer' ? toAccount : null,
                paymentMethodId: method?.id ?? null,
              },
              revision: {
                effectiveFrom: value ? effective : today,
                firstOn: first,
                interval,
                amount: money.amount,
                status,
                currency: price.currency,
                foreignAmount: price.currency ? price.foreignAmount : null,
                fxRate: price.currency ? price.fxRate : null,
                fxRateOn: price.currency ? price.fxRateOn : null,
              },
              exceptions: value?.exceptions ?? [],
              planChange: !value && changed && usesCard ? planPayload(plan) : null,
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
        {usesCurrency ? (
          <CurrencyAmount
            label="청구 금액"
            value={money}
            onChange={setMoney}
            date={first > today ? today : first}
          />
        ) : (
          <label>
            청구 금액
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={money.amount}
              onChange={(e) => setMoney(moneyValue({ amount: e.target.value }))}
            />
          </label>
        )}
        <div className="form-grid">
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
          <label>
            {value ? '결제 기준일' : '첫 결제일'}
            <input required type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
          </label>
        </div>
        {usesCard && (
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
        )}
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
              value={method?.accountId ?? account}
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="">선택</option>
              {data?.accounts
                .filter((a) => !a.archived || a.id === account || a.id === method?.accountId)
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
                .filter(
                  (c) =>
                    (!c.archived || c.id === category) &&
                    c.kind === (kind === 'income' ? 'income' : 'expense'),
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {!value && usesCard && interval !== 'once' && (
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
            {value && (
              <label>
                조건 적용일
                <input
                  required
                  type="date"
                  min={today}
                  value={effective}
                  onChange={(e) => setEffective(e.target.value)}
                />
              </label>
            )}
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
          {value && ' 요금제를 바꿨다면 일정 카드의 ‘요금제 변경’을 이용해 주세요.'}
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
