'use client';
import { useMemo, useState } from 'react';
import { Gauge, ShieldAlert, Target, Wallet } from 'lucide-react';
import { useLedger, useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { Decimal, formatKrw, sumMoney } from '@/modules/ledger/money';
import { monthIncome, type MonthSource } from '@/modules/forecast/month';
import { resolveBudgetCap, summarizeBudget } from '../calculate';
import type { BudgetRule } from '../types';
import { BudgetPanel } from './budget-panel';
export function BudgetPage() {
  const { data, error } = useWorkspace();
  const [month, setMonth] = useState('');
  const selected = month || data?.today.slice(0, 7) || '';
  const { snapshot } = useLedger(selected);
  const income = useMemo(
    () =>
      data && selected ? monthIncome(data as unknown as MonthSource, selected, data.today) : null,
    [data, selected],
  );
  const rules = (data?.budgets ?? []) as BudgetRule[];
  const summaries = (data?.categories ?? [])
    .filter((c) => c.kind === 'expense' && !c.archived)
    .map((c) =>
      summarizeBudget(
        resolveBudgetCap(rules, c.id, selected, income?.totalKrw),
        snapshot?.totals.categorySpent[c.id] ?? '0',
      ),
    )
    .filter((b) => b.cap !== null);
  const capTotal = sumMoney(summaries.map((b) => b.cap!)),
    spentTotal = sumMoney(summaries.map((b) => b.spent)),
    left = new Decimal(capTotal).minus(spentTotal),
    over = summaries.filter((b) => b.status === 'over').length;
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>예산</h1>
          <p className="muted">카테고리마다 이번 달 얼마까지 쓸지 정하고 지켜봐요.</p>
        </div>
      </div>
      <div className="toolbar">
        <input
          aria-label="예산 조회 월"
          type="month"
          value={selected}
          onChange={(e) => setMonth(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="stat-grid">
        <section className="card stat highlight">
          <div className="stat-label">
            <Target size={15} />
            한도 합계
          </div>
          <div className="stat-value" data-testid="budget-cap-total">
            {formatKrw(capTotal)}
          </div>
          <div className="stat-foot">한도를 정한 카테고리 {summaries.length}개</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <Wallet size={15} />
            한도 안에서 쓴 돈
          </div>
          <div className="stat-value">{formatKrw(spentTotal)}</div>
          <div className="stat-foot">한도를 정한 카테고리의 순지출</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <Gauge size={15} />
            남은 한도
          </div>
          <div className={`stat-value ${left.isNegative() ? 'negative' : ''}`}>
            {formatKrw(left.toFixed(0))}
          </div>
          <div className="stat-foot">한도 합계 − 쓴 돈</div>
        </section>
        <section className="card stat">
          <div className="stat-label">
            <ShieldAlert size={15} />
            초과 카테고리
          </div>
          <div className={`stat-value ${over ? 'negative' : ''}`}>
            {over}
            <small>개</small>
          </div>
          <div className="stat-foot">
            {income ? `월 수입 ${formatKrw(income.totalKrw)} 기준` : '—'}
          </div>
        </section>
      </div>
      <BudgetPanel month={selected} />
    </div>
  );
}
