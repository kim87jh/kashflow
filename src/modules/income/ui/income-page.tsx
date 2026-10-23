'use client';
import { useMemo, useState } from 'react';
import { ArrowDownLeft, CalendarClock, Landmark, Plus, Wallet } from 'lucide-react';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { useMutation } from '@/lib/client-request';
import { Decimal, formatKrw, sumMoney } from '@/modules/ledger/money';
import { IncomeForm } from './income-form';
import { CategoryForm } from '@/modules/ledger/ui/category-form';
import { CategorySettings } from '@/modules/ledger/ui/category-settings';
import { Modal } from '@/components/modal';
import { monthIncome, previousMonth, type MonthSource } from '@/modules/forecast/month';
import { currentPlan, scheduleContextOn } from '@/modules/schedules/expand';
import type { ForecastItem } from '@/modules/forecast/types';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { Category, Transaction } from '@/modules/ledger/types';
type Row = { key: string; label: string; received: string; pending: string };
function group(
  received: { key: string; amount: string }[],
  pending: { key: string; amount: string }[],
  label: (key: string) => string,
): Row[] {
  const keys = [...new Set([...received, ...pending].map((x) => x.key))];
  return keys
    .map((key) => ({
      key,
      label: label(key),
      received: sumMoney(received.filter((x) => x.key === key).map((x) => x.amount)),
      pending: sumMoney(pending.filter((x) => x.key === key).map((x) => x.amount)),
    }))
    .toSorted((a, b) =>
      new Decimal(b.received).plus(b.pending).cmp(new Decimal(a.received).plus(a.pending)),
    );
}
function Bars({ rows, total }: { rows: Row[]; total: string }) {
  const max = Decimal.max(1, new Decimal(total));
  return (
    <div className="income-bars">
      {rows.map((r) => {
        const received = new Decimal(r.received).div(max).mul(100).toNumber(),
          pending = new Decimal(r.pending).div(max).mul(100).toNumber();
        return (
          <div className="income-bar-row" key={r.key}>
            <div className="row between">
              <span className="item-name">{r.label}</span>
              <strong className="mono">
                {formatKrw(new Decimal(r.received).plus(r.pending).toFixed(0))}
              </strong>
            </div>
            <div
              className="income-bar"
              role="img"
              aria-label={`${r.label} 받은 수입 ${formatKrw(r.received)}, 받을 예정 ${formatKrw(r.pending)}`}
            >
              <span className="received" style={{ width: `${received}%` }} />
              <span className="pending" style={{ width: `${pending}%` }} />
            </div>
            <p className="item-meta">
              받음 {formatKrw(r.received)}
              {r.pending !== '0' ? ` · 예정 ${formatKrw(r.pending)}` : ''}
            </p>
          </div>
        );
      })}
    </div>
  );
}
export function IncomePage() {
  const { data, error, refresh } = useWorkspace(),
    { run, busy, error: mutationError } = useMutation();
  const [month, setMonth] = useState(''),
    [adding, setAdding] = useState(false),
    [edit, setEdit] = useState<Transaction | null>(null),
    [remove, setRemove] = useState<Transaction | null>(null),
    [addingCategory, setAddingCategory] = useState(false),
    [category, setCategory] = useState<Category | null>(null),
    [editMonthly, setEditMonthly] = useState<StoredSchedule | null>(null),
    [ending, setEnding] = useState<StoredSchedule | null>(null),
    [endOn, setEndOn] = useState(''),
    [confirm, setConfirm] = useState<{ item: ForecastItem; schedule: StoredSchedule } | null>(null),
    [confirmAmount, setConfirmAmount] = useState(''),
    [confirmDate, setConfirmDate] = useState('');
  const selected = month || data?.today.slice(0, 7) || '';
  const source = data as unknown as MonthSource | null;
  const income = useMemo(
    () => (source && selected ? monthIncome(source, selected, data!.today) : null),
    [source, selected, data],
  );
  const last = useMemo(
    () => (source && selected ? monthIncome(source, previousMonth(selected), data!.today) : null),
    [source, selected, data],
  );
  const schedules = (data?.schedules ?? []) as StoredSchedule[];
  const today = data?.today ?? '';
  // Monthly incomes: income schedules whose plan repeats every month.
  const monthly = schedules.flatMap((s) => {
    const plan = currentPlan(s.revisions, today);
    const ctx = scheduleContextOn(s, s.revisions, today);
    if (!plan || plan.interval === 'once' || ctx.kind !== 'income') return [];
    const end = s.revisions
      .toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      .find((r) => r.effectiveFrom > today && r.status !== 'active');
    return [{ schedule: s, plan, ctx, end }];
  });
  const pendingWithContext = (income?.pending ?? []).map((i) => {
    const s = schedules.find((x) => x.id === i.ref.sourceId);
    const ctx = s ? scheduleContextOn(s, s.revisions, i.ref.scheduledOn) : null;
    return {
      item: i,
      name: s?.name ?? '정기 수입',
      accountId: ctx?.accountId ?? '',
      categoryId: ctx?.categoryId ?? null,
    };
  });
  const categoryName = (id: string) => {
    const c = data?.categories.find((x) => x.id === id);
    return c ? `${c.name}${c.archived ? ' (삭제됨)' : ''}` : '미분류';
  };
  const accountName = (id: string) =>
    data?.accounts.find((a) => a.id === id)?.name ?? '알 수 없는 계좌';
  const byCategory = group(
    (income?.received ?? []).map((t) => ({ key: t.categoryId ?? '', amount: t.amount })),
    pendingWithContext.map((p) => ({ key: p.categoryId ?? '', amount: p.item.amount })),
    categoryName,
  );
  const byAccount = group(
    (income?.received ?? []).map((t) => ({ key: t.accountId, amount: t.amount })),
    pendingWithContext.map((p) => ({ key: p.accountId, amount: p.item.amount })),
    accountName,
  );
  const rows = (income?.received ?? []).toSorted((a, b) =>
    b.occurredOn.localeCompare(a.occurredOn),
  );
  const change =
    income && last && last.receivedKrw !== '0'
      ? new Decimal(income.receivedKrw).minus(last.receivedKrw).div(last.receivedKrw).mul(100)
      : null;
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>수입</h1>
          <p className="muted">무엇이, 어느 통장으로 들어오는지 한눈에.</p>
        </div>
        <button className="button primary" disabled={!data} onClick={() => setAdding(true)}>
          <Plus size={16} />
          수입 추가
        </button>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="toolbar">
        <input
          aria-label="조회 월"
          type="month"
          value={selected}
          onChange={(e) => setMonth(e.target.value)}
        />
      </div>
      <div className="stat-grid">
        <section className="card stat highlight">
          <div className="stat-label">
            <Wallet size={15} />월 수입 합계
          </div>
          <div className="stat-value" data-testid="income-total">
            {income ? formatKrw(income.totalKrw) : '—'}
          </div>
          <div className="stat-foot">받은 수입 + 받을 예정 수입 · % 예산 기준</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <ArrowDownLeft size={15} />
            받은 수입
          </div>
          <div className="stat-value">{income ? formatKrw(income.receivedKrw) : '—'}</div>
          <div className="stat-foot">
            {change
              ? `지난달보다 ${change.isNegative() ? '' : '+'}${change.toFixed(1)}%`
              : '실제로 입금된 수입'}
          </div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <CalendarClock size={15} />
            받을 예정 수입
          </div>
          <div className="stat-value">{income ? formatKrw(income.pendingKrw) : '—'}</div>
          <div className="stat-foot">매월 받는 수입과 예정 수입</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <Landmark size={15} />
            입금 계좌
          </div>
          <div className="stat-value">
            {byAccount.length}
            <small>곳</small>
          </div>
          <div className="stat-foot">이번 달 수입이 들어오는 계좌 수</div>
        </section>
      </div>
      <div className="grid-equal">
        <section className="card">
          <div className="card-head">
            <h2>카테고리별 수입</h2>
            <span className="tag">{selected}</span>
          </div>
          <div className="card-body">
            {byCategory.length ? (
              <Bars rows={byCategory} total={income!.totalKrw} />
            ) : (
              <p className="muted">이번 달 수입 기록이 아직 없어요.</p>
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>입금 계좌별 정리</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>계좌</th>
                  <th className="amount">받은 수입</th>
                  <th className="amount">받을 예정</th>
                  <th className="amount">합계</th>
                </tr>
              </thead>
              <tbody>
                {byAccount.map((r) => (
                  <tr key={r.key}>
                    <td className="item-name">{r.label}</td>
                    <td className="amount positive">{formatKrw(r.received)}</td>
                    <td className="amount">{formatKrw(r.pending)}</td>
                    <td className="amount">
                      {formatKrw(new Decimal(r.received).plus(r.pending).toFixed(0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!byAccount.length && (
              <p className="empty muted">입금 기록이 생기면 계좌별로 정리돼요.</p>
            )}
          </div>
        </section>
      </div>
      {monthly.length > 0 && (
        <section className="card section-gap">
          <div className="card-head">
            <h2>매월 받는 수입</h2>
          </div>
          <div className="card-body">
            {monthly.map(({ schedule: s, plan, ctx, end }) => (
              <div className="list-row" key={s.id}>
                <div>
                  <div className="item-name">{s.name}</div>
                  <div className="item-meta">
                    {plan.status === 'active'
                      ? `매월 ${Number(plan.firstOn.slice(8))}일 · ${accountName(ctx.accountId)}`
                      : plan.status === 'paused'
                        ? '일시 정지'
                        : '종료'}
                    {end &&
                      ` · ${end.effectiveFrom}부터 ${end.status === 'paused' ? '일시 정지' : '종료'}`}
                  </div>
                </div>
                <div>
                  <strong className="mono">{formatKrw(plan.amount)}</strong>
                  {plan.status === 'active' && (
                    <div className="row">
                      <button className="text-action" onClick={() => setEditMonthly(s)}>
                        수정
                      </button>
                      <button
                        className="text-action negative"
                        onClick={() => {
                          setEnding(s);
                          setEndOn(today);
                        }}
                      >
                        종료
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {pendingWithContext.length > 0 && (
        <section className="card section-gap">
          <div className="card-head">
            <h2>받을 예정 수입</h2>
          </div>
          <div className="card-body">
            {pendingWithContext.map((p) => (
              <div className="list-row" key={`${p.item.ref.sourceId}:${p.item.ref.scheduledOn}`}>
                <div>
                  <div className="item-name">{p.name}</div>
                  <div className="item-meta">
                    {p.item.dueOn} · {accountName(p.accountId)}
                    {p.item.dueOn < today ? ' · 미수령' : ''}
                  </div>
                </div>
                <div>
                  <strong className="mono">{formatKrw(p.item.amount)}</strong>
                  {p.item.dueOn <= today && (
                    <button
                      className="button secondary compact"
                      onClick={() => {
                        const s = schedules.find((x) => x.id === p.item.ref.sourceId);
                        if (!s) return;
                        setConfirm({ item: p.item, schedule: s });
                        setConfirmAmount(p.item.amount);
                        setConfirmDate(p.item.dueOn);
                      }}
                    >
                      입금 확인
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="card section-gap">
        <div className="card-head">
          <h2>
            수입 내역 <span className="muted">{rows.length}</span>
          </h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>날짜</th>
                <th>카테고리</th>
                <th>입금 계좌</th>
                <th className="amount">금액</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td>{t.occurredOn.slice(5)}</td>
                  <td>
                    <div className="item-name">{categoryName(t.categoryId ?? '')}</div>
                    {t.memo && <div className="item-meta">{t.memo}</div>}
                  </td>
                  <td>{accountName(t.accountId)}</td>
                  <td className="amount positive">{formatKrw(t.amount)}</td>
                  <td>
                    <div className="row">
                      <button className="text-action" onClick={() => setEdit(t)}>
                        수정
                      </button>
                      <button className="text-action negative" onClick={() => setRemove(t)}>
                        삭제
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="empty">
              <h2>이번 달 수입 기록이 없어요</h2>
              <p>‘수입 추가’로 월급·부수입을 기록하거나, 매월 받는 수입으로 등록해 보세요.</p>
            </div>
          )}
        </div>
      </section>
      <section className="card section-gap">
        <div className="card-head">
          <h2>수입 카테고리</h2>
          <button
            className="text-action"
            aria-label="수입 카테고리 추가"
            onClick={() => setAddingCategory(true)}
          >
            <Plus size={12} />
            카테고리 추가
          </button>
        </div>
        <div className="card-body category-choices">
          {data?.categories
            .filter((c) => c.kind === 'income' && !c.archived)
            .map((c) => (
              <button
                key={c.id}
                className="category-choice"
                aria-label={`${c.name} 카테고리 편집`}
                onClick={() => setCategory(c)}
              >
                {c.name}
              </button>
            ))}
          {!data?.categories.some((c) => c.kind === 'income' && !c.archived) && (
            <p className="muted">급여, 부수입 같은 수입 카테고리를 추가해 보세요.</p>
          )}
        </div>
      </section>
      {(adding || edit) && (
        <IncomeForm
          value={edit ?? undefined}
          onClose={() => {
            setAdding(false);
            setEdit(null);
          }}
        />
      )}
      {editMonthly && <IncomeForm schedule={editMonthly} onClose={() => setEditMonthly(null)} />}
      {ending &&
        (() => {
          const plan = currentPlan(ending.revisions, today)!;
          return (
            <Modal title="매월 수입 종료" onClose={() => setEnding(null)}>
              <form
                className="form-stack"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const { revisions: _r, exceptions, occurrences: _o, ...base } = ending;
                  if (
                    await run(
                      '/api/schedules',
                      {
                        schedule: base,
                        revision: {
                          effectiveFrom: endOn,
                          firstOn: plan.firstOn,
                          interval: plan.interval,
                          amount: plan.amount,
                          status: 'cancelled',
                          currency: plan.currency ?? null,
                          foreignAmount: plan.foreignAmount ?? null,
                          fxRate: plan.fxRate ?? null,
                          fxRateOn: plan.fxRateOn ?? null,
                        },
                        exceptions,
                      },
                      ending.version,
                    )
                  ) {
                    await refresh();
                    setEnding(null);
                  }
                }}
              >
                <p className="muted">{ending.name} · 종료일부터는 입금 예정에 잡히지 않아요.</p>
                <label>
                  종료일
                  <input
                    required
                    type="date"
                    min={today}
                    value={endOn}
                    onChange={(e) => setEndOn(e.target.value)}
                  />
                </label>
                {mutationError && (
                  <p role="alert" className="notice error">
                    {mutationError}
                  </p>
                )}
                <div className="modal-actions">
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setEnding(null)}
                  >
                    취소
                  </button>
                  <button className="button danger" disabled={busy}>
                    종료
                  </button>
                </div>
              </form>
            </Modal>
          );
        })()}
      {confirm && (
        <Modal title="입금 확인" onClose={() => setConfirm(null)}>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const ctx = scheduleContextOn(
                confirm.schedule,
                confirm.schedule.revisions,
                confirm.item.ref.scheduledOn,
              );
              if (
                await run(`/api/schedules/${confirm.schedule.id}`, {
                  ref: confirm.item.ref,
                  entry: {
                    kind: 'income',
                    amount: confirmAmount,
                    occurredOn: confirmDate,
                    accountId: ctx.accountId,
                    toAccountId: null,
                    categoryId: ctx.categoryId,
                    paymentMethodId: null,
                    memo: confirm.schedule.name,
                    refundOfId: null,
                    refundReason: null,
                    occurrence: confirm.item.ref,
                  },
                })
              ) {
                await refresh();
                setConfirm(null);
              }
            }}
          >
            <p className="muted">
              {confirm.schedule.name} · 예정일 {confirm.item.ref.scheduledOn}
            </p>
            <div className="form-grid">
              <label>
                실제 입금액
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]+"
                  value={confirmAmount}
                  onChange={(e) => setConfirmAmount(e.target.value)}
                />
              </label>
              <label>
                실제 입금일
                <input
                  required
                  type="date"
                  max={today}
                  value={confirmDate}
                  onChange={(e) => setConfirmDate(e.target.value)}
                />
              </label>
            </div>
            {mutationError && (
              <p role="alert" className="notice error">
                {mutationError}
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={() => setConfirm(null)}>
                취소
              </button>
              <button className="button primary" disabled={busy}>
                입금 완료로 저장
              </button>
            </div>
          </form>
        </Modal>
      )}
      {addingCategory && <CategoryForm kind="income" onClose={() => setAddingCategory(false)} />}
      {category && (
        <CategorySettings category={category} month={selected} onClose={() => setCategory(null)} />
      )}
      {remove && (
        <Modal title="수입 삭제" onClose={() => setRemove(null)}>
          <p className="muted">
            {remove.occurredOn} · {formatKrw(remove.amount)} 기록을 삭제할까요? 계좌 잔액에 바로
            반영돼요.
          </p>
          {mutationError && (
            <p role="alert" className="notice error section-gap">
              {mutationError}
            </p>
          )}
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setRemove(null)}>
              취소
            </button>
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (await run(`/api/entries/${remove.id}`, undefined, remove.version, 'DELETE')) {
                  await refresh();
                  setRemove(null);
                }
              }}
            >
              삭제
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
