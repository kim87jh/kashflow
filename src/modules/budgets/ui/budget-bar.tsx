import { formatKrw } from '@/modules/ledger/money';
import { budgetBar } from '../calculate';
import type { BudgetSummary } from '../types';
const labels = {
  ok: '여유',
  near: '한도 임박',
  reached: '한도 도달',
  over: '한도 초과',
  unset: '',
};
// Green while comfortable, amber from 80% of the limit, and a red overflow segment past it.
export function BudgetBar({ summary }: { summary: BudgetSummary }) {
  const bar = budgetBar(summary);
  return (
    <div
      className={`budget-bar ${bar.level}`}
      role="img"
      aria-label={
        bar.level === 'unset'
          ? '한도 미설정'
          : `${labels[bar.level]} · ${Math.round(bar.ratio * 100)}% 사용`
      }
    >
      <div className="budget-bar-fill" style={{ width: `${bar.fill}%` }} />
      {bar.overflow > 0 && (
        <div
          className="budget-bar-over"
          style={{ width: `${bar.overflow}%` }}
          title={`초과 ${formatKrw(summary.over)}`}
        />
      )}
      {bar.level === 'over' && <span className="budget-bar-cap" style={{ left: `${bar.fill}%` }} />}
    </div>
  );
}
export function budgetLabel(summary: BudgetSummary) {
  const bar = budgetBar(summary);
  if (summary.status === 'unset') return '한도를 설정해 보세요';
  if (summary.status === 'over') return `초과 ${formatKrw(summary.over)}`;
  if (summary.status === 'reached') return '한도에 도달했어요';
  return bar.level === 'near'
    ? `한도 임박 · 남음 ${formatKrw(summary.remaining!)}`
    : `남음 ${formatKrw(summary.remaining!)}`;
}
export function budgetTone(summary: BudgetSummary) {
  const level = budgetBar(summary).level;
  return level === 'over'
    ? 'negative'
    : level === 'near' || level === 'reached'
      ? 'warning-text'
      : 'positive';
}
