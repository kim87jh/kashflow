import { Decimal, formatKrw } from '@/modules/ledger/money';
import type { Category } from '@/modules/ledger/types';
export type BreakdownRow = {
  categoryId: string | null;
  count: number;
  monthlyKrw: string;
  outstandingKrw?: string;
};
/** Category list with proportional bars, shared by subscriptions and debts. */
export function CategoryBreakdown({
  rows,
  categories,
  unit = '월',
}: {
  rows: BreakdownRow[];
  categories: Category[];
  unit?: string;
}) {
  const max = rows.reduce((m, r) => Decimal.max(m, new Decimal(r.monthlyKrw)), new Decimal(1));
  return (
    <div className="breakdown">
      {rows.map((r) => {
        const c = categories.find((x) => x.id === r.categoryId);
        return (
          <div className="breakdown-row" key={r.categoryId ?? 'none'}>
            <div className="row between">
              <span className="item-name">
                {c ? `${c.name}${c.archived ? ' (삭제됨)' : ''}` : '미분류'}
                <span className="muted"> · {r.count}건</span>
              </span>
              <strong className="mono">
                {unit} {formatKrw(r.monthlyKrw)}
              </strong>
            </div>
            <div className="breakdown-track">
              <span
                style={{ width: `${new Decimal(r.monthlyKrw).div(max).mul(100).toNumber()}%` }}
              />
            </div>
            {r.outstandingKrw !== undefined && (
              <p className="item-meta">남은 원금 {formatKrw(r.outstandingKrw)}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
