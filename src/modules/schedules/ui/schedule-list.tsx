'use client';
import { useMemo, useState } from 'react';
import { Plus, CalendarDays } from 'lucide-react';
import Link from 'next/link';
import { Modal } from '@/components/modal';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { useMutation } from '@/lib/client-request';
import { formatKrw, sumMoney } from '@/modules/ledger/money';
import type { ForecastItem } from '@/modules/forecast/types';
import type { OccurrenceRef, TransactionInput } from '@/modules/ledger/types';
import type { StoredSchedule } from '../types';
import {
  expandSchedule,
  monthlyEquivalent,
  anchoredDate,
  scheduleContextOn,
  currentPlan,
  revisionOn,
} from '../expand';
import { ScheduleForm } from './schedule-form';
import { PlanChangeDialog } from './plan-change';
import { withCardTiming } from '@/modules/cards/billing';
import { methodKindLabels } from '@/modules/ledger/ui/quick-expense-dialog';
import { formatForeign } from '@/modules/fx/currency';
import { CurrencyAmount, moneyValue, type MoneyValue } from '@/modules/fx/ui/currency-amount';
import type { PaymentMethod } from '@/modules/ledger/types';
import { recurringSummary } from '@/modules/forecast/summaries';
import { CategoryBreakdown } from '@/components/category-breakdown';
export function ScheduleList() {
  const { data, error } = useWorkspace(),
    [editing, setEditing] = useState<StoredSchedule | null | undefined>(),
    [pay, setPay] = useState<ForecastItem | null>(null),
    [exception, setException] = useState<ForecastItem | null>(null),
    [planFor, setPlanFor] = useState<StoredSchedule | null>(null),
    [month, setMonth] = useState('');
  const allSchedules = (data?.schedules ?? []) as StoredSchedule[],
    today = data?.today ?? '',
    selected = month || today.slice(0, 7);
  // 정기 납부 = subscriptions and recurring expenses. Monthly income lives in 수입.
  const schedules = allSchedules.filter((s) => {
    const kind = scheduleContextOn(s, s.revisions, today).kind;
    return (
      (kind === 'subscription' || kind === 'expense') &&
      s.revisions.some((r) => r.interval !== 'once')
    );
  });
  const methods = useMemo(() => data?.paymentMethods ?? [], [data]);
  const all = useMemo(
    () =>
      withCardTiming(
        allSchedules.flatMap((s) =>
          expandSchedule(
            s,
            s.revisions,
            s.exceptions,
            data?.transactions.flatMap((t) => (t.occurrence ? [t.occurrence] : [])) ?? [],
            {
              from: s.revisions.reduce((min, r) => (r.firstOn < min ? r.firstOn : min), today),
              to: today ? anchoredDate(today, 18, 'month') : '',
            },
          ),
        ),
        methods,
      ),
    [allSchedules, data, today, methods],
  );
  const outflows = all.filter((i) => i.direction !== 'in');
  const rows = outflows.filter((i) => i.dueOn.startsWith(selected));
  const total = sumMoney(
    rows.filter((i) => i.state === 'pending' && i.direction === 'out').map((i) => i.amount),
  );
  const overdue = outflows.filter((i) => i.state === 'pending' && i.dueOn < today);
  const summary = useMemo(() => recurringSummary(schedules, today), [schedules, today]);
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>정기 납부</h1>
          <p className="muted">반복되는 결제도, 잊지 않고 한눈에.</p>
        </div>
        <button disabled={!data} className="button primary" onClick={() => setEditing(null)}>
          <Plus size={16} />
          정기 납부 추가
        </button>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {schedules.length > 0 && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>카테고리별 정기 지출</h2>
              <p className="item-meta">활성 정기 지출의 월 환산 비용 · 연 결제는 ÷ 12</p>
            </div>
          </div>
          <div className="card-body">
            <div className="recurring-total" data-testid="recurring-total">
              <span>
                전체 <strong>{summary.count}</strong>건
              </span>
              <span>
                월 <strong>{formatKrw(summary.monthlyKrw)}</strong>
              </span>
              <span className="muted">연 {formatKrw(summary.yearlyKrw)}</span>
            </div>
            {summary.byCategory.length > 0 && (
              <CategoryBreakdown rows={summary.byCategory} categories={data?.categories ?? []} />
            )}
          </div>
        </section>
      )}
      {!data?.accounts.length && (
        <div className="notice">
          일정을 등록하려면 <Link href="/accounts">계좌</Link>와{' '}
          <Link href="/transactions">카테고리</Link>를 먼저 추가해 주세요.
        </div>
      )}
      <div className="grid-equal section-gap">
        {schedules.map((s) => {
          const current = currentPlan(s.revisions, today),
            next = all.find(
              (i) => i.ref.sourceId === s.id && i.state === 'pending' && i.dueOn >= today,
            ),
            context = scheduleContextOn(s, s.revisions, today),
            method = methods.find((m) => m.id === context.paymentMethodId);
          const equivalent = current ? monthlyEquivalent(current.amount, current.interval) : null;
          const plannable = current?.status === 'active' && current.interval !== 'once';
          // A pause or end already planned for a later date.
          const upcoming = s.revisions
            .toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
            .find((r) => r.effectiveFrom > today && r.status !== (current?.status ?? 'active'));
          return (
            <section className="card debt-card" data-testid="schedule-card" key={s.id}>
              <div className="row between">
                <span className="item-icon">
                  <CalendarDays size={18} />
                </span>
                <div className="row">
                  {plannable && (
                    <button className="text-action" onClick={() => setPlanFor(s)}>
                      요금제 변경
                    </button>
                  )}
                  <button
                    className="text-action"
                    aria-label={`${s.name} 정기 납부 수정`}
                    onClick={() => setEditing(s)}
                  >
                    수정
                  </button>
                </div>
              </div>
              <h2 className="section-gap">{s.name}</h2>
              <div className="debt-value">{current ? formatKrw(current.amount) : '—'}</div>
              {current?.currency && current.foreignAmount && (
                <div className="item-meta">
                  {formatForeign(current.currency, current.foreignAmount)} · 원화는 예상 금액
                </div>
              )}
              <div className="metric-row">
                <span>
                  {current?.interval === 'year'
                    ? '연 청구'
                    : current?.interval === 'month'
                      ? '월 청구'
                      : '일회 청구'}{' '}
                  {current ? formatKrw(current.amount) : '—'}
                </span>
                <span className={`tag ${current?.status === 'active' ? 'green' : 'amber'}`}>
                  {current?.status === 'active'
                    ? '활성'
                    : current?.status === 'paused'
                      ? '일시 정지'
                      : '종료'}
                </span>
              </div>
              {upcoming && (
                <p className="notice warning">
                  {upcoming.effectiveFrom}부터{' '}
                  {upcoming.status === 'active'
                    ? '다시 결제돼요'
                    : upcoming.status === 'paused'
                      ? '일시 정지돼요'
                      : '종료돼요'}
                  .
                </p>
              )}
              {equivalent !== null && current?.status === 'active' && (
                <div className="metric-row">월 환산 {formatKrw(equivalent)}</div>
              )}
              <div className="metric-row">
                <span>{context.kind === 'income' ? '입금 계좌' : '결제 수단'}</span>
                <strong>
                  {context.kind === 'income'
                    ? (data?.accounts.find((a) => a.id === context.accountId)?.name ?? '—')
                    : methodText(method, data?.accounts, context.accountId)}
                </strong>
              </div>
              <div className="metric-row">
                <span>다음 결제</span>
                <strong>
                  {next?.dueOn ?? '예정 없음'}
                  {next?.cashOn && next.cashOn !== next.dueOn ? ` · 출금 ${next.cashOn}` : ''}
                </strong>
              </div>
              {(s.planChanges?.length ?? 0) > 0 && (
                <details className="inline-details plan-history">
                  <summary>요금제 변경 내역 · {s.planChanges!.length}건</summary>
                  <ol>
                    {s.planChanges!.toReversed().map((c) => (
                      <li key={c.id}>
                        <strong className="mono">{c.changedOn}</strong>
                        <div>
                          {c.fromInterval && c.fromAmount
                            ? `${planPrice(c.fromInterval, c.fromAmount, c.fromCurrency, c.fromForeignAmount)} → `
                            : ''}
                          {planPrice(c.toInterval, c.toAmount, c.toCurrency, c.toForeignAmount)}
                        </div>
                        <div className="item-meta">
                          {c.chargeAmount
                            ? `변경일 차액 ${planPrice(null, c.chargeAmount, c.chargeCurrency, c.chargeForeignAmount)} 결제 · `
                            : '차액 결제 없음 · '}
                          새 요금제 첫 결제 {c.toFirstOn}
                        </div>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </section>
          );
        })}
      </div>
      {!schedules.length && (
        <section className="card empty">
          <div className="empty-icon">
            <CalendarDays />
          </div>
          <h2>다음 결제일, 미리 챙겨 보세요</h2>
          <p>넷플릭스 같은 구독부터 관리비·보험료까지 매월·매년 나가는 돈을 등록할 수 있어요.</p>
        </section>
      )}
      <section className="card section-gap">
        <div className="card-head">
          <h2>결제 일정</h2>
          <div className="toolbar-group">
            <input
              type="month"
              aria-label="일정 조회 월"
              value={selected}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
        </div>
        <div className="card-body">
          <div className="row between">
            <p className="muted">선택한 달의 미결제 유출</p>
            <strong data-testid="scheduled-month-total">{formatKrw(total)}</strong>
          </div>
          {rows.map((i) => (
            <OccurrenceRow
              key={`${i.ref.sourceId}:${i.ref.scheduledOn}`}
              item={i}
              name={allSchedules.find((s) => s.id === i.ref.sourceId)?.name ?? ''}
              today={today}
              methods={methods}
              onPay={() => setPay(i)}
              onException={() => setException(i)}
            />
          ))}
          {!rows.length && <p className="muted section-gap">이 달에는 예정된 결제가 없어요.</p>}
        </div>
      </section>
      {overdue.some((i) => !i.dueOn.startsWith(selected)) && (
        <details className="card section-gap overdue-list">
          <summary>
            미결제 일정 {overdue.filter((i) => !i.dueOn.startsWith(selected)).length}건
          </summary>
          {overdue
            .filter((i) => !i.dueOn.startsWith(selected))
            .map((i) => (
              <OccurrenceRow
                key={`${i.ref.sourceId}:${i.ref.scheduledOn}`}
                item={i}
                name={allSchedules.find((s) => s.id === i.ref.sourceId)?.name ?? ''}
                today={today}
                methods={methods}
                onPay={() => setPay(i)}
                onException={() => setException(i)}
              />
            ))}
        </details>
      )}
      {editing !== undefined && (
        <ScheduleForm value={editing ?? undefined} onClose={() => setEditing(undefined)} />
      )}{' '}
      {pay && (
        <PaymentForm
          item={pay}
          schedule={allSchedules.find((s) => s.id === pay.ref.sourceId)!}
          onClose={() => setPay(null)}
        />
      )}{' '}
      {planFor && <PlanChangeDialog schedule={planFor} onClose={() => setPlanFor(null)} />}
      {exception && (
        <ExceptionForm
          item={exception}
          schedule={allSchedules.find((s) => s.id === exception.ref.sourceId)!}
          onClose={() => setException(null)}
        />
      )}
    </div>
  );
}
/** "월 $110.00 (147,740원)" — the price of a plan, original currency first. */
function planPrice(
  interval: string | null,
  amount: string,
  currency: 'USD' | 'JPY' | 'EUR' | null | undefined,
  foreignAmount: string | null,
) {
  const unit = interval === 'year' ? '연 ' : interval === 'month' ? '월 ' : '';
  return currency && foreignAmount
    ? `${unit}${formatForeign(currency, foreignAmount)} (${formatKrw(amount)})`
    : `${unit}${formatKrw(amount)}`;
}
function methodText(
  method: PaymentMethod | undefined,
  accounts: { id: string; name: string }[] | undefined,
  accountId: string,
) {
  const account = accounts?.find((a) => a.id === accountId)?.name ?? '계좌';
  if (!method) return `${account} · 직접 결제`;
  return method.kind === 'credit'
    ? `${methodKindLabels.credit} ${method.name} · ${method.payDay}일 ${account} 출금`
    : `${methodKindLabels[method.kind]} ${method.name} · ${account}`;
}
function OccurrenceRow({
  item,
  name,
  today,
  methods,
  onPay,
  onException,
}: {
  item: ForecastItem;
  name: string;
  today: string;
  methods: PaymentMethod[];
  onPay: () => void;
  onException: () => void;
}) {
  const method = methods.find((m) => m.id === item.paymentMethodId);
  return (
    <div className="list-row">
      <div>
        <div className="item-name">{name}</div>
        <div className="item-meta">
          {item.dueOn} {item.ref.scheduledOn !== item.dueOn ? `· 원래 ${item.ref.scheduledOn}` : ''}{' '}
          ·{' '}
          {item.state === 'paid'
            ? '결제 완료'
            : item.state === 'skipped'
              ? '건너뜀'
              : item.dueOn < today
                ? '미결제'
                : '예정'}
          {method ? ` · ${methodKindLabels[method.kind]} ${method.name}` : ''}
          {item.cashOn && item.cashOn !== item.dueOn ? ` · 통장 출금 ${item.cashOn}` : ''}
        </div>
      </div>
      <div>
        <div className="item-amount">{formatKrw(item.amount)}</div>
        {item.currency && item.foreignAmount && (
          <div className="item-meta">{formatForeign(item.currency, item.foreignAmount)}</div>
        )}
        {item.state !== 'paid' && (
          <div className="row">
            <button className="text-action" onClick={onException}>
              회차 변경
            </button>
            {item.state === 'pending' && (
              <button className="button secondary compact" onClick={onPay}>
                결제 확인
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
function PaymentForm({
  item,
  schedule,
  onClose,
}: {
  item: ForecastItem;
  schedule: StoredSchedule;
  onClose: () => void;
}) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const context = scheduleContextOn(schedule, schedule.revisions, item.ref.scheduledOn);
  const revision = revisionOn(schedule.revisions, item.ref.scheduledOn);
  const kind = context.kind === 'subscription' ? 'expense' : context.kind;
  const usesCurrency = ['expense', 'refund', 'income'].includes(kind);
  const [money, setMoney] = useState<MoneyValue>(() =>
    moneyValue(
      usesCurrency && item.currency
        ? { amount: '', currency: item.currency, foreignAmount: item.foreignAmount }
        : { amount: item.amount },
    ),
  );
  const cards = (data?.paymentMethods ?? []).filter(
    (m) => m.kind !== 'cash' && (!m.archived || m.id === context.paymentMethodId),
  );
  const [date, setDate] = useState(data?.today ?? ''),
    [existing, setExisting] = useState(''),
    [methodId, setMethodId] = useState(
      kind === 'expense' && cards.some((m) => m.id === context.paymentMethodId && !m.archived)
        ? (context.paymentMethodId ?? '')
        : '',
    );
  const method = kind === 'expense' ? cards.find((m) => m.id === methodId) : undefined;
  const eligible = data?.transactions.filter((t) => t.kind === kind && !t.occurrence) ?? [],
    selected = eligible.find((t) => t.id === existing);
  return (
    <Modal title="결제 확인" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const entry: TransactionInput = selected
            ? { ...selected, occurrence: item.ref as OccurrenceRef }
            : {
                kind,
                ...(usesCurrency ? money : moneyValue({ amount: money.amount })),
                occurredOn: date,
                accountId: method?.accountId ?? context.accountId,
                toAccountId: context.toAccountId,
                categoryId: context.categoryId,
                paymentMethodId: method?.id ?? null,
                memo: schedule.name,
                refundOfId: null,
                refundReason: null,
                occurrence: item.ref as OccurrenceRef,
              };
          if (
            await run(`/api/schedules/${schedule.id}`, { ref: item.ref, entry }, selected?.version)
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <p className="muted">
          {schedule.name} · 원래 예정일 {item.ref.scheduledOn}
          {revision?.currency && revision.foreignAmount
            ? ` · ${formatForeign(revision.currency, revision.foreignAmount)}`
            : ''}
        </p>
        <label>
          실제 결제 거래
          <select value={existing} onChange={(e) => setExisting(e.target.value)}>
            <option value="">새 실제 거래로 기록</option>
            {eligible.map((t) => (
              <option key={t.id} value={t.id}>
                {t.occurredOn} · {formatKrw(t.amount)} · {t.memo ?? '기록된 거래'}
              </option>
            ))}
          </select>
        </label>
        {!selected && (
          <>
            <label>
              실제 결제일
              <input
                required
                type="date"
                max={data?.today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            {usesCurrency ? (
              <CurrencyAmount
                label="실제 결제 금액"
                value={money}
                onChange={setMoney}
                date={date}
              />
            ) : (
              <label>
                실제 결제 금액
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]+"
                  value={money.amount}
                  onChange={(e) => setMoney(moneyValue({ amount: e.target.value }))}
                />
              </label>
            )}
            {kind === 'expense' && cards.length > 0 && (
              <label>
                결제 수단
                <select value={methodId} onChange={(e) => setMethodId(e.target.value)}>
                  <option value="">계좌에서 직접 · 자동이체</option>
                  {cards
                    .filter((m) => !m.archived)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {methodKindLabels[m.kind]} · {m.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {method?.kind === 'credit' && (
              <p className="item-meta">지출은 {date}에 잡히고, 통장에서는 카드 결제일에 빠져요.</p>
            )}
          </>
        )}
        <p className="notice">
          회차를 결제 완료로 처리합니다. 실제 청구액이 다르면 수정해 주세요. 부분 납부는 지원하지
          않습니다.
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
            결제 완료로 저장
          </button>
        </div>
      </form>
    </Modal>
  );
}
function ExceptionForm({
  item,
  schedule,
  onClose,
}: {
  item: ForecastItem;
  schedule: StoredSchedule;
  onClose: () => void;
}) {
  const { refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const [date, setDate] = useState(item.dueOn),
    [skip, setSkip] = useState(item.state === 'skipped');
  return (
    <Modal title="회차 변경" onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const { revisions: _revisions, exceptions, ...base } = schedule;
          const result = await run(
            '/api/schedules',
            {
              schedule: base,
              revision: null,
              exceptions: [
                ...exceptions.filter((x) => x.originalOn !== item.ref.scheduledOn),
                {
                  originalOn: item.ref.scheduledOn,
                  overrideOn: date === item.ref.scheduledOn ? null : date,
                  skip,
                },
              ],
            },
            schedule.version,
          );
          if (result) {
            await refresh();
            onClose();
          }
        }}
      >
        <p className="muted">
          {schedule.name} · 원래 예정일 {item.ref.scheduledOn}
        </p>
        <label>
          변경 결제일
          <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="checkbox-label">
          <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
          이번 회차 건너뛰기
        </label>
        <p className="muted">다음 회차의 기준일은 바뀌지 않습니다.</p>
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
            저장
          </button>
        </div>
      </form>
    </Modal>
  );
}
