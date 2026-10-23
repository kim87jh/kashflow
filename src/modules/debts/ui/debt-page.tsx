'use client';
import { useState } from 'react';
import { Plus, Landmark } from 'lucide-react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw, Decimal } from '@/modules/ledger/money';
import type { Category } from '@/modules/ledger/types';
import type { StoredDebt, DebtProjection } from '../types';
import { DebtForm } from './debt-form';
import { debtSummary } from '@/modules/forecast/summaries';
import { dueDates, installmentProgress, pastInstallments, projectStoredDebt } from '../history';
const statusLabels: Record<DebtProjection['status'], string> = {
  paid: '완납',
  amortizing: '상환 진행 중',
  unpayable: '상환 계획 조정 필요',
  beyond_horizon: '완료일 미정 · 1,200회차 초과',
};
type CategoryRow = ReturnType<typeof debtSummary>['byCategory'][number];
/** Bar length = the category's whole principal; the filled part = principal repaid so far. */
function DebtCategoryBars({ rows, categories }: { rows: CategoryRow[]; categories: Category[] }) {
  return (
    <div className="breakdown">
      {rows.map((r) => {
        const c = categories.find((x) => x.id === r.categoryId);
        const whole = new Decimal(r.paidKrw).plus(r.outstandingKrw);
        const percent = whole.isZero() ? 0 : new Decimal(r.paidKrw).div(whole).mul(100).toNumber();
        return (
          <div className="breakdown-row" key={r.categoryId ?? 'none'}>
            <div className="row between">
              <span className="item-name">
                {c ? `${c.name}${c.archived ? ' (삭제됨)' : ''}` : '미분류'}
                <span className="muted"> · {r.count}건</span>
              </span>
              <span className="mono">
                월 <strong>{formatKrw(r.monthlyKrw)}</strong>
                <span className="muted"> · 남은 원금 </span>
                <strong>{formatKrw(r.outstandingKrw)}</strong>
              </span>
            </div>
            <div
              className="breakdown-track"
              role="img"
              aria-label={`갚은 원금 ${formatKrw(r.paidKrw)}, 남은 원금 ${formatKrw(r.outstandingKrw)}`}
            >
              <span style={{ width: `${percent}%` }} />
            </div>
            <p className="item-meta">
              갚은 원금 {formatKrw(r.paidKrw)} ({percent.toFixed(1)}%) · 전체{' '}
              {formatKrw(whole.toFixed(0))}
            </p>
          </div>
        );
      })}
    </div>
  );
}
export function DebtPage() {
  const { data, error, refresh } = useWorkspace(),
    { run, busy, error: mutationError } = useMutation();
  const debts = (data?.debts ?? []) as StoredDebt[];
  const today = data?.today ?? '';
  const summary = data ? debtSummary(debts, today) : null;
  const [editing, setEditing] = useState<StoredDebt | null | undefined>(),
    [deleting, setDeleting] = useState<StoredDebt | null>(null);
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>부채 · 할부</h1>
          <p className="muted">얼마나 갚았는지, 언제 가벼워지는지.</p>
        </div>
        <button disabled={!data} className="button primary" onClick={() => setEditing(null)}>
          <Plus size={16} />
          부채 · 할부 추가
        </button>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {summary && debts.length > 0 && (
        <>
          <div className="stat-grid three">
            <section className="card stat highlight">
              <div className="stat-label">전체 부채 · 할부</div>
              <div className="stat-value" data-testid="debt-count">
                {summary.count}
                <small>건</small>
              </div>
              <div className="stat-foot">아직 다 갚지 않은 항목</div>
            </section>
            <section className="card stat">
              <div className="stat-label">남은 원금 합계</div>
              <div className="stat-value" data-testid="debt-outstanding-total">
                {formatKrw(summary.outstandingKrw)}
              </div>
              <div className="stat-foot">지난 회차는 납부한 것으로 계산</div>
            </section>
            <section className="card stat">
              <div className="stat-label">월 상환 비용</div>
              <div className="stat-value" data-testid="debt-monthly-total">
                {formatKrw(summary.monthlyKrw)}
              </div>
              <div className="stat-foot">현재 조건의 월 납입액 합계</div>
            </section>
          </div>
          {summary.byCategory.length > 0 && (
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>카테고리별 부채 · 할부</h2>
                  <p className="item-meta">막대 전체 = 원금, 채워진 부분 = 지금까지 갚은 원금</p>
                </div>
              </div>
              <div className="card-body">
                <DebtCategoryBars rows={summary.byCategory} categories={data?.categories ?? []} />
              </div>
            </section>
          )}
        </>
      )}
      {!debts.length && (
        <section className="card empty">
          <div className="empty-icon">
            <Landmark />
          </div>
          <h2>상환의 끝을 함께 그려 보세요</h2>
          <p>현재 원금과 월 납입액을 등록하면 예상 상환표가 만들어져요.</p>
        </section>
      )}
      <div className="grid-equal section-gap">
        {debts.map((debt) => {
          const p = projectStoredDebt(debt, today),
            past = pastInstallments(debt, today),
            basis = debt.originalPrincipal ?? debt.principal;
          const percent =
            basis !== '0'
              ? Decimal.min(
                  100,
                  Decimal.max(0, new Decimal(basis).minus(p.outstanding).div(basis).mul(100)),
                ).toNumber()
              : 100;
          const paidCount = past.filter((r) => r.paid).length;
          const total = ['amortizing', 'paid'].includes(p.status)
            ? paidCount + p.schedule.length
            : null;
          const progress = installmentProgress(debt, debt.terms, today, total);
          const card = data?.paymentMethods?.find((m) => m.id === debt.paymentMethodId);
          const account = data?.accounts.find((a) => a.id === debt.accountId)?.name;
          const unpaid = past.filter((r) => !r.paid);
          const numbers = new Map(
            dueDates(debt, debt.terms, p.schedule.at(-1)?.scheduledOn ?? today).map((d) => [
              d.due,
              d.no,
            ]),
          );
          return (
            <section className="card debt-card" key={debt.id}>
              <div className="row between">
                <h2>{debt.name}</h2>
                <div className="row">
                  <button className="text-action" onClick={() => setEditing(debt)}>
                    부채 수정
                  </button>
                  {!debt.payments.length && (
                    <button className="text-action negative" onClick={() => setDeleting(debt)}>
                      부채 삭제
                    </button>
                  )}
                </div>
              </div>
              <p className="item-meta">남은 원금</p>
              <div className="debt-value" data-testid="debt-outstanding">
                {formatKrw(p.outstanding)}
              </div>
              <span className={`tag ${p.status === 'unpayable' ? 'red' : 'green'}`}>
                {statusLabels[p.status]}
              </span>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${percent}%` }} />
              </div>
              <div className="metric-row">
                <span>{debt.originalPrincipal ? '최초 대출 이후' : '등록 이후'} 상환 진행률</span>
                <strong>{percent.toFixed(1)}%</strong>
              </div>
              <div className="metric-row">
                <span>현재 회차</span>
                <strong data-testid="debt-current-installment">
                  {progress.passed ? `${progress.passed}회차까지 지남` : '첫 상환 전'}
                  {total !== null ? ` / 총 ${total}회차` : ''}
                </strong>
              </div>
              {progress.nextOn && p.status !== 'paid' && (
                <div className="metric-row">
                  <span>다음 상환</span>
                  <strong>
                    {progress.nextNo}회차 · {progress.nextOn}
                  </strong>
                </div>
              )}
              <div className="metric-row">
                <span>예상 완료일</span>
                <strong>{p.status === 'paid' ? '완납' : (p.estimatedEndOn ?? '미정')}</strong>
              </div>
              <div className="metric-row">
                <span>상환 방법</span>
                <strong>
                  {card
                    ? `신용카드 할부 · ${card.name} (${account} 출금)`
                    : `${account ?? '계좌'}에서 상환`}
                </strong>
              </div>
              {unpaid.length > 0 && (
                <p className="notice warning">
                  미지불로 표시한 회차가 {unpaid.length}개 있어요 (
                  {unpaid.map((r) => `${r.no}회차`).join(', ')}). 냈다면 ‘부채 수정’에서 지불 완료로
                  바꿔 주세요.
                </p>
              )}
              {p.status === 'unpayable' && (
                <p className="notice warning">
                  월 납입액이 예상 이자 이하입니다. 납입액이나 금리를 조정해야 완료일을 계산할 수
                  있어요.
                </p>
              )}
              <div className="repayment-block">
                <h3>상환 내역</h3>
                <details className="inline-details">
                  <summary>남은 상환 내역 · {p.schedule.length}회차</summary>
                  <div className="table-wrap section-gap">
                    <table className="history-table">
                      <thead>
                        <tr>
                          <th>회차</th>
                          <th>예정일</th>
                          <th className="amount">원금</th>
                          <th className="amount">이자</th>
                          <th className="amount">합계</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.schedule.slice(0, 120).map((row) => (
                          <tr
                            key={row.scheduledOn}
                            className={row.scheduledOn <= today ? 'unpaid' : ''}
                          >
                            <td>{numbers.get(row.scheduledOn) ?? '—'}회차</td>
                            <td className="mono">
                              {row.scheduledOn}
                              {row.scheduledOn <= today ? ' · 미지불' : ''}
                            </td>
                            <td className="amount">{formatKrw(row.principal)}</td>
                            <td className="amount">{formatKrw(row.interest)}</td>
                            <td className="amount">{formatKrw(row.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {p.schedule.length > 120 && (
                      <p className="muted">
                        먼저 120회차를 표시합니다. 예상 완료일은 전체 상환표로 계산했습니다.
                      </p>
                    )}
                    {!p.schedule.length && <p className="muted">남은 상환이 없어요.</p>}
                  </div>
                </details>
                <details className="inline-details">
                  <summary>실제 상환 내역 · {paidCount}회차</summary>
                  <div className="table-wrap section-gap">
                    <table className="history-table">
                      <thead>
                        <tr>
                          <th>회차</th>
                          <th>상환일</th>
                          <th className="amount">납부 금액</th>
                          <th className="amount">원금 · 이자</th>
                          <th>상태</th>
                        </tr>
                      </thead>
                      <tbody>
                        {past.map((r) => (
                          <tr key={r.scheduledOn} className={r.paid ? '' : 'unpaid'}>
                            <td>{r.no}회차</td>
                            <td className="mono">{r.scheduledOn}</td>
                            <td className="amount">{r.paid ? formatKrw(r.amount) : '—'}</td>
                            <td className="amount item-meta">
                              {r.paid
                                ? `${formatKrw(r.principal)} · ${formatKrw(r.interest)}`
                                : '—'}
                            </td>
                            <td>
                              <span className={`status-toggle ${r.paid ? 'paid' : 'unpaid'}`}>
                                {r.paid ? '지불 완료' : '미지불'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!past.length && <p className="muted">아직 지난 상환일이 없어요.</p>}
                  </div>
                </details>
                <p className="item-meta">
                  상환은 따로 기록하지 않아요. 실제 돈은 지출의 카드 대금이나 계좌 이체로 잡히고,
                  여기서는 지난 회차를 납부한 것으로 계산해요. 금액이 다르거나 내지 않은 회차는
                  ‘부채 수정’의 지난 회차 표에서 고쳐 주세요.
                </p>
              </div>
            </section>
          );
        })}
      </div>
      {editing !== undefined && (
        <DebtForm value={editing ?? undefined} onClose={() => setEditing(undefined)} />
      )}
      {deleting && (
        <Modal title="부채 삭제" onClose={() => setDeleting(null)}>
          <p className="muted">{deleting.name}의 등록 정보와 상환 내역을 삭제합니다.</p>
          {mutationError && (
            <p role="alert" className="notice error">
              {mutationError}
            </p>
          )}
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setDeleting(null)}>
              취소
            </button>
            <button
              disabled={busy}
              className="button danger"
              onClick={async () => {
                if (await run(`/api/debts/${deleting.id}`, undefined, deleting.version, 'DELETE')) {
                  await refresh();
                  setDeleting(null);
                }
              }}
            >
              부채 삭제 확정
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
