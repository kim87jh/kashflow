'use client';
import { useState } from 'react';
import { Plus, Landmark } from 'lucide-react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw, Decimal, sumMoney } from '@/modules/ledger/money';
import { projectDebt } from '../project';
import type { StoredDebt, StoredDebtPayment, DebtProjection } from '../types';
import { DebtForm } from './debt-form';
import { PaymentForm } from './payment-form';
import { debtSummary } from '@/modules/forecast/summaries';
import { CategoryBreakdown } from '@/components/category-breakdown';
import { installmentProgress } from '../history';
const statusLabels: Record<DebtProjection['status'], string> = {
  paid: '완납',
  amortizing: '상환 진행 중',
  unpayable: '상환 계획 조정 필요',
  beyond_horizon: '완료일 미정 · 1,200회차 초과',
};
export function DebtPage() {
  const { data, error, refresh } = useWorkspace(),
    { run, busy, error: mutationError } = useMutation();
  const debts = (data?.debts ?? []) as StoredDebt[];
  const summary = data ? debtSummary(debts, data.today) : null;
  const [editing, setEditing] = useState<StoredDebt | null | undefined>(),
    [pay, setPay] = useState<{ debt: StoredDebt; value?: StoredDebtPayment } | null>(null),
    [cancel, setCancel] = useState<StoredDebtPayment | null>(null),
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
              <div className="stat-foot">실제 상환 기록 기준</div>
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
                <h2>카테고리별 부채 · 할부</h2>
              </div>
              <div className="card-body">
                <CategoryBreakdown rows={summary.byCategory} categories={data?.categories ?? []} />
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
          const p = projectDebt(debt, debt.terms, debt.payments, data!.today),
            basis = debt.originalPrincipal ?? debt.principal;
          const percent =
            basis !== '0'
              ? Decimal.min(
                  100,
                  Decimal.max(0, new Decimal(basis).minus(p.outstanding).div(basis).mul(100)),
                ).toNumber()
              : 100;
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
              <p className="item-meta">실제 남은 원금</p>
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
                <span>예상 완료일</span>
                <strong>{p.status === 'paid' ? '완납' : (p.estimatedEndOn ?? '미정')}</strong>
              </div>
              <div className="metric-row">
                <span>원금 기준일</span>
                <strong>{debt.basisOn}</strong>
              </div>
              {(() => {
                const total = ['amortizing', 'paid'].includes(p.status)
                  ? debt.payments.filter((x) => x.kind === 'regular').length + p.schedule.length
                  : null;
                const progress = installmentProgress(debt, debt.terms, data!.today, total);
                const card = data?.paymentMethods?.find((m) => m.id === debt.paymentMethodId);
                const account = data?.accounts.find((a) => a.id === debt.accountId)?.name;
                const unpaid = p.items.filter((i) => i.dueOn <= data!.today).length;
                return (
                  <>
                    <div className="metric-row">
                      <span>현재 회차</span>
                      <strong data-testid="debt-current-installment">
                        {progress.passed ? `${progress.passed}회차까지 지남` : '첫 상환 전'}
                        {total !== null ? ` / 총 ${total}회차` : ''}
                      </strong>
                    </div>
                    {progress.nextOn && (
                      <div className="metric-row">
                        <span>다음 상환</span>
                        <strong>
                          {progress.nextNo}회차 · {progress.nextOn}
                        </strong>
                      </div>
                    )}
                    <div className="metric-row">
                      <span>상환 방법</span>
                      <strong>
                        {card
                          ? `신용카드 할부 · ${card.name} (${account} 출금)`
                          : `${account ?? '계좌'}에서 상환`}
                      </strong>
                    </div>
                    {unpaid > 0 && (
                      <p className="notice warning">
                        지난 상환일 중 미납 {unpaid}회차가 있어요. 냈다면 ‘부채 수정’의 지난 회차
                        표에서 지불 완료로 바꿔 주세요.
                      </p>
                    )}
                  </>
                );
              })()}
              {p.outstanding === '0' && p.status !== 'paid' && (
                <p className="notice">원금은 상환했어요. 남은 이자 납부를 확인해 주세요.</p>
              )}
              {p.status === 'unpayable' && (
                <p className="notice warning">
                  월 납입액이 예상 이자 이하입니다. 납입액이나 금리를 조정해야 완료일을 계산할 수
                  있어요.
                </p>
              )}
              <button className="button primary section-gap" onClick={() => setPay({ debt })}>
                상환 기록
              </button>
              <details className="inline-details">
                <summary>예상 상환표 · {p.schedule.length}회차</summary>
                <p className="muted section-gap">
                  현재 조건이 유지되고 미납 회차를 이번 달에 정리하는 가정입니다. 실제 은행의 일할
                  이자와 다를 수 있어요.
                </p>
                <div className="table-wrap section-gap">
                  <table>
                    <thead>
                      <tr>
                        <th>예정일</th>
                        <th className="amount">원금</th>
                        <th className="amount">이자</th>
                        <th className="amount">합계</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.schedule.slice(0, 120).map((row) => (
                        <tr key={row.scheduledOn}>
                          <td>{row.scheduledOn}</td>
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
                </div>
              </details>
              <details className="inline-details" open={debt.payments.length > 0 || undefined}>
                <summary>실제 상환 내역 · {debt.payments.length}건</summary>
                {debt.payments.map((payment) => (
                  <div className="list-row" key={payment.id}>
                    <div>
                      <div className="item-name">
                        {payment.paidOn} · {payment.kind === 'extra' ? '추가 원금' : '정기 상환'}
                      </div>
                      <div className="item-meta">
                        원금 {formatKrw(payment.principal)} · 이자 {formatKrw(payment.interest)} ·
                        수수료 {formatKrw(payment.fee)}
                      </div>
                    </div>
                    <div>
                      <div className="item-amount">
                        {formatKrw(sumMoney([payment.principal, payment.interest, payment.fee]))}
                      </div>
                      <div className="row">
                        <button
                          className="text-action"
                          onClick={() => setPay({ debt, value: payment })}
                        >
                          상환 수정
                        </button>
                        <button className="text-action negative" onClick={() => setCancel(payment)}>
                          상환 취소
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </details>
            </section>
          );
        })}
      </div>
      {editing !== undefined && (
        <DebtForm value={editing ?? undefined} onClose={() => setEditing(undefined)} />
      )}{' '}
      {pay && <PaymentForm debt={pay.debt} value={pay.value} onClose={() => setPay(null)} />}{' '}
      {deleting && (
        <Modal title="부채 삭제" onClose={() => setDeleting(null)}>
          <p className="muted">
            상환 이력이 없는 {deleting.name}의 등록 정보와 예상표를 삭제합니다.
          </p>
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
      )}{' '}
      {cancel && (
        <Modal title="상환 취소" onClose={() => setCancel(null)}>
          <p className="muted">이 상환의 현금 거래를 삭제하고 원금 잔액을 복원합니다.</p>
          {mutationError && (
            <p role="alert" className="notice error">
              {mutationError}
            </p>
          )}
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setCancel(null)}>
              닫기
            </button>
            <button
              disabled={busy}
              className="button danger"
              onClick={async () => {
                if (
                  await run(
                    `/api/entries/${cancel.transactionId}`,
                    undefined,
                    cancel.version,
                    'DELETE',
                  )
                ) {
                  await refresh();
                  setCancel(null);
                }
              }}
            >
              상환 취소 확정
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
