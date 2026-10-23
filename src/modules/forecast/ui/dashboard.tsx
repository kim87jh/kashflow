'use client';
import { useMemo } from 'react';
import Link from 'next/link';
import {
  Wallet,
  ArrowDownLeft,
  CalendarDays,
  ArrowUpRight,
  ArrowRight,
  RefreshCw,
  ChartNoAxesColumnIncreasing,
  ShieldAlert,
  ShieldCheck,
  Shield,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw, Decimal } from '@/modules/ledger/money';
import { makeDashboard, type DashboardSource } from '../snapshot';
import type { StoredSchedule } from '@/modules/schedules/types';
import type { StoredDebt } from '@/modules/debts/types';
import { BudgetBar } from '@/modules/budgets/ui/budget-bar';
import { budgetBar } from '@/modules/budgets/calculate';
export function Dashboard() {
  const { data, error, refresh } = useWorkspace();
  const result = useMemo(
    () => (data ? makeDashboard(data as unknown as DashboardSource, data.today) : null),
    [data],
  );
  if (!data || !result)
    return (
      <div className="page">
        <h1>나의 현금흐름</h1>
        {error ? (
          <div className="notice error section-gap" role="alert">
            {error}
            <button className="button secondary compact" onClick={() => void refresh()}>
              다시 조회
            </button>
          </div>
        ) : (
          <p className="skeleton" role="status">
            나의 현금흐름을 불러오고 있어요…
          </p>
        )}
      </div>
    );
  const { ledger, budgets, forecast, living } = result;
  const methods = data.paymentMethods ?? [];
  const chart = data.categories
    .filter(
      (c) =>
        c.kind === 'expense' &&
        ledger.totals.categorySpent[c.id] &&
        ledger.totals.categorySpent[c.id] !== '0',
    )
    .map((c) => ({
      name: c.name,
      money: ledger.totals.categorySpent[c.id],
      value: Number(ledger.totals.categorySpent[c.id]),
      over: budgets[c.id]?.status === 'over',
    }))
    .toSorted((a, b) => b.value - a.value);
  const schedules = (data.schedules ?? []) as StoredSchedule[],
    debts = (data.debts ?? []) as StoredDebt[];
  const unset = Object.values(budgets).filter((b) => b.status === 'unset').length;
  const items = forecast.items;
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>
            오늘의 흐름, 내일의 여유<span className="heading-dot">.</span>
          </h1>
          <p className="muted">
            {data.today.replaceAll('-', '.')} 기준 · 나의 현금흐름을 한눈에 살펴보세요.
          </p>
        </div>
        <button
          className="button secondary compact"
          onClick={() => void refresh()}
          aria-label="현금흐름 새로고침"
        >
          <RefreshCw size={14} />
          새로고침
        </button>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="stat-grid">
        <section className="card stat highlight">
          <div className="stat-label">
            <Wallet size={15} />
            현재 현금 잔액
          </div>
          <div className="stat-value" data-testid="cash-balance">
            {formatKrw(ledger.totals.cashKrw)}
          </div>
          <div className="stat-foot">현금 · 은행 계좌의 실제 잔액</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <ArrowDownLeft size={15} />
            이번 달 실제 지출
          </div>
          <div className="stat-value" data-testid="month-expense">
            {formatKrw(forecast.currentMonth.actualExpenseKrw)}
          </div>
          <div className="stat-foot">
            예정 포함{' '}
            <strong data-testid="current-month-forecast">
              {formatKrw(forecast.currentMonth.expectedExpenseKrw)}
            </strong>
          </div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <CalendarDays size={15} />
            다음 달 예상 지출
          </div>
          <div className="stat-value" data-testid="next-month-expense">
            {formatKrw(forecast.nextMonth.expectedExpenseKrw)}
          </div>
          <div className="stat-foot">구독 · 정기 지출 · 상환 예정</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <ChartNoAxesColumnIncreasing size={15} />
            이번 달 말 예상 현금
          </div>
          <div
            className={`stat-value ${new Decimal(forecast.monthEndCashKrw).isNegative() ? 'negative' : ''}`}
            data-testid="month-end-cash"
          >
            {formatKrw(forecast.monthEndCashKrw)}
          </div>
          <div className="stat-foot">미결제 유출을 이번 달 정리하는 가정</div>
        </section>
      </div>
      <section className={`card living-card ${living.level}`} data-testid="living-budget">
        <div className="living-main">
          <div className="stat-label">
            {living.level === 'danger' ? (
              <ShieldAlert size={15} />
            ) : living.level === 'safe' ? (
              <ShieldCheck size={15} />
            ) : (
              <Shield size={15} />
            )}
            이번 달 가용 생활비
          </div>
          <div className="stat-value" data-testid="living-available">
            {formatKrw(living.availableKrw)}
          </div>
          <p className="living-formula">
            월 수입 {formatKrw(living.incomeKrw)} − 부채 · 할부 상환{' '}
            {formatKrw(living.fixed.debtKrw)} − 구독 · 정기 지출{' '}
            {formatKrw(living.fixed.scheduleKrw)}
          </p>
        </div>
        <div className="living-check">
          <span className={`living-badge ${living.level}`}>
            {living.level === 'danger'
              ? '위험'
              : living.level === 'caution'
                ? '주의'
                : living.level === 'safe'
                  ? '여유'
                  : '확인 필요'}
          </span>
          {living.hasEssential ? (
            <p>
              지난달 필수 지출 <strong>{formatKrw(living.lastEssentialKrw)}</strong>
              <br />
              {new Decimal(living.marginKrw).isNegative()
                ? `가용 생활비가 ${formatKrw(new Decimal(living.marginKrw).neg().toFixed(0))} 부족해요.`
                : `필수 지출을 빼고 ${formatKrw(living.marginKrw)} 남아요.`}
            </p>
          ) : (
            <p>
              식비 · 주거비처럼 꼭 나가는 지출 카테고리에 ‘필수’를 표시하면 지난달 필수 지출과
              비교해 알려 드려요.
            </p>
          )}
        </div>
      </section>
      {!data.accounts.length && (
        <section className="card empty">
          <div className="empty-icon">
            <Wallet />
          </div>
          <h2>오늘, 나의 첫 기록을 남겨 보세요</h2>
          <p>실제 계좌 잔액을 등록하면 현금흐름을 정리할 수 있어요.</p>
          <Link href="/accounts" className="button primary">
            첫 계좌 등록하기
            <ArrowRight size={15} />
          </Link>
        </section>
      )}
      <div className="grid-two">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>이번 달 지출은 어디로?</h2>
              <p className="item-meta">실제 지출에서 환불을 차감한 카테고리별 금액</p>
            </div>
            <span className="tag">{forecast.currentMonth.month}</span>
          </div>
          <div className="card-body">
            {chart.length ? (
              <>
                <div
                  className="chart-box"
                  role="img"
                  aria-label="카테고리별 실제 순지출 세로 막대 차트"
                >
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart data={chart} margin={{ left: 0, right: 8, top: 12, bottom: 5 }}>
                      <XAxis
                        dataKey="name"
                        interval={0}
                        tick={{ fontSize: 10, fill: '#6c7f72' }}
                        tickFormatter={(v: string) => (v.length > 5 ? `${v.slice(0, 5)}…` : v)}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={44}
                        tick={{ fontSize: 9, fill: '#97a198' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(value) =>
                          Math.abs(value) >= 10000 ? `${value / 10000}만` : String(value)
                        }
                      />
                      <Tooltip
                        cursor={{ fill: '#f3f7f4' }}
                        content={({ active, payload }) =>
                          active && payload?.[0] ? (
                            <div className="chart-tooltip">
                              {String(payload[0].payload.name)}
                              <strong>{formatKrw(String(payload[0].payload.money))}</strong>
                            </div>
                          ) : null
                        }
                      />
                      <ReferenceLine y={0} stroke="#dce7df" />
                      <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={38}>
                        {chart.map((row) => (
                          <Cell
                            key={row.name}
                            fill={row.value < 0 ? '#6eaeb6' : row.over ? '#ce8074' : '#65a17e'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="category-totals">
                  {chart.map((row) => (
                    <div className="metric-row" key={row.name}>
                      <span>{row.name}</span>
                      <strong>{formatKrw(row.money)}</strong>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="empty">
                <p>이번 달의 첫 기록을 기다리고 있어요.</p>
                <span className="muted">지출이 쌓이면 나의 소비 패턴이 보여요.</span>
              </div>
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>예산, 여유 있게</h2>
            <Link href="/budgets" className="text-action">
              전체 보기 <ArrowUpRight size={12} />
            </Link>
          </div>
          <div className="card-body">
            {data.categories
              .filter((c) => c.kind === 'expense' && !c.archived)
              .slice(0, 4)
              .map((c) => {
                const b = budgets[c.id],
                  level = budgetBar(b).level;
                return (
                  <div className="budget-row" key={c.id}>
                    <div className="row between">
                      <span className="item-name">{c.name}</span>
                      <span
                        className={`item-meta ${level === 'over' ? 'negative' : level === 'near' || level === 'reached' ? 'warning-text' : ''}`}
                      >
                        {b.status === 'unset'
                          ? '한도 미설정'
                          : b.status === 'over'
                            ? `${formatKrw(b.over)} 초과`
                            : b.status === 'reached'
                              ? '한도 도달'
                              : level === 'near'
                                ? `한도 임박 · ${formatKrw(b.remaining!)} 남음`
                                : `${formatKrw(b.remaining!)} 남음`}
                      </span>
                    </div>
                    <BudgetBar summary={b} />
                    <p className="item-meta">
                      {formatKrw(b.spent)}
                      {b.cap !== null ? ` / ${formatKrw(b.cap)}` : ''}
                    </p>
                  </div>
                );
              })}
            <p className="item-meta section-gap">
              {unset
                ? `${unset}개 카테고리에 한도가 설정되지 않았어요.`
                : '남은 한도는 다음 달로 이월되지 않아요.'}
            </p>
            <div className="notice section-gap">
              월 수입 <strong>{formatKrw(result.income.totalKrw)}</strong> · 받은 수입{' '}
              {formatKrw(result.income.receivedKrw)}
              {result.income.pendingKrw !== '0'
                ? ` + 받을 예정 ${formatKrw(result.income.pendingKrw)}`
                : ''}
            </div>
          </div>
        </section>
      </div>
      <section className="card section-gap" data-testid="forecast-details">
        <div className="card-head">
          <div>
            <h2>다가오는 현금흐름</h2>
            <p className="item-meta">이번 달 · 다음 달의 미결제 내역</p>
          </div>
          <Link href="/subscriptions" className="text-action">
            정기 납부 관리 <ArrowUpRight size={12} />
          </Link>
        </div>
        {forecast.overdueOutKrw !== '0' && (
          <p className="notice warning forecast-notice">
            지난 미결제 유출 {formatKrw(forecast.overdueOutKrw)}이 월말 예상 현금에 포함돼요. 과거
            미수령 수입은 현금에 더하지 않아요.
          </p>
        )}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>예정일</th>
                <th>내용</th>
                <th>구분</th>
                <th className="amount">금액</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 100).map((item) => {
                const isDebt = item.ref.source === 'debt',
                  isCard = item.ref.source === 'card',
                  name = isDebt
                    ? debts.find((d) => d.id === item.ref.sourceId)?.name
                    : isCard
                      ? methods.find((m) => m.id === item.ref.sourceId)?.name
                      : schedules.find((s) => s.id === item.ref.sourceId)?.name;
                return (
                  <tr key={`${item.ref.source}:${item.ref.sourceId}:${item.ref.scheduledOn}`}>
                    <td>{item.dueOn}</td>
                    <td>
                      <Link
                        className="item-name"
                        href={
                          isDebt
                            ? '/debts'
                            : isCard
                              ? '/accounts'
                              : item.kind === 'income'
                                ? '/income'
                                : '/subscriptions'
                        }
                      >
                        {name ?? '예정 거래'}
                      </Link>
                      <div className="item-meta">
                        {isDebt
                          ? '부채 · 할부 상환'
                          : isCard
                            ? '신용카드 대금'
                            : item.kind === 'subscription'
                              ? '구독'
                              : '예정 거래'}
                      </div>
                    </td>
                    <td>
                      {item.direction === 'in'
                        ? '유입'
                        : item.direction === 'neutral'
                          ? '내부 이체'
                          : '유출'}
                    </td>
                    <td className={`amount ${item.direction === 'in' ? 'positive' : ''}`}>
                      {formatKrw(item.amount)}
                    </td>
                    <td>
                      <span className={`tag ${item.dueOn < data.today ? 'amber' : ''}`}>
                        {item.dueOn < data.today
                          ? item.direction === 'in'
                            ? '미수령'
                            : '미결제'
                          : '예정'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!items.length && (
            <div className="empty">
              <h2>다가오는 일정이 없어요</h2>
              <p>구독과 정기 지출을 등록하면 다음 달까지 미리 볼 수 있어요.</p>
              <Link className="button secondary" href="/subscriptions">
                정기 납부 등록하기
              </Link>
            </div>
          )}
        </div>
        <p className="forecast-footnote">
          예상액은 등록된 일정과 현재 상환 조건을 기준으로 계산해요. 일상 지출을 자동 추측하지
          않으며, 투자 입출금은 현금에만 반영해요.
          {items.length > 100
            ? ' 먼저 100건을 표시합니다. 요약 금액은 전체 내역으로 계산합니다.'
            : ''}
        </p>
      </section>
    </div>
  );
}
