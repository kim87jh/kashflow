'use client';
import { useMemo, useState } from 'react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { formatKrw, sumMoney } from '@/modules/ledger/money';
import { cashDate } from '@/modules/cards/billing';
import type { DebtPayment, DebtTerms, StoredDebt } from '../types';
import {
  installmentHistory,
  installmentPayment,
  installmentProgress,
  type HistoryOverride,
} from '../history';
import { projectDebt } from '../project';
export function DebtForm({ value, onClose }: { value?: StoredDebt; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation(),
    today = data?.today ?? '',
    latest =
      value?.terms
        .toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        .filter((t) => t.effectiveFrom <= today)
        .at(-1) ?? value?.terms.at(-1);
  const credit = (data?.paymentMethods ?? []).filter(
    (m) => m.kind === 'credit' && (!m.archived || m.id === value?.paymentMethodId),
  );
  const [name, setName] = useState(value?.name ?? ''),
    [principal, setPrincipal] = useState(value?.principal ?? ''),
    [original, setOriginal] = useState(value?.originalPrincipal ?? ''),
    [basis, setBasis] = useState(value?.basisOn ?? today),
    [effective, setEffective] = useState(today),
    [rate, setRate] = useState(latest?.annualRatePct ?? '0'),
    [monthly, setMonthly] = useState(latest?.monthlyPayment ?? ''),
    [months, setMonths] = useState(''),
    [day, setDay] = useState(latest?.payDay ?? Number(today.slice(8) || 1)),
    [methodId, setMethodId] = useState(value?.paymentMethodId ?? ''),
    [firstDue, setFirstDue] = useState(value?.firstDueOn ?? ''),
    [account, setAccount] = useState(
      value?.accountId ?? data?.accounts.find((a) => !a.archived)?.id ?? '',
    ),
    [category, setCategory] = useState(
      value?.categoryId ??
        data?.categories.find((c) => c.kind === 'expense' && !c.archived)?.id ??
        '',
    ),
    [overrides, setOverrides] = useState<Record<string, HistoryOverride>>(
      () => value?.installments ?? {},
    ),
    [editingRow, setEditingRow] = useState<string | null>(null);
  const method = credit.find((m) => m.id === methodId);
  // A card installment is paid on the card's pay day: it is set from the card, not typed.
  const payDay = method?.payDay ?? day;
  // ... and first billed on the card's pay day after the purchase's statement closes.
  const firstDueOn = method ? firstDue || (basis ? cashDate(basis, method) : '') : null;
  // Editing: rate, payment or pay day changes take effect from a chosen date.
  const termsChanged =
    !!latest &&
    (rate !== latest.annualRatePct ||
      monthly !== latest.monthlyPayment ||
      payDay !== latest.payDay);
  // Past installments use the saved terms; a new debt uses what is being entered.
  const terms: DebtTerms[] = useMemo(
    () =>
      value?.terms.length
        ? value.terms
        : [
            {
              effectiveFrom: basis,
              annualRatePct: /^\d+(\.\d+)?$/.test(rate) ? rate : '0',
              monthlyPayment: /^\d+$/.test(monthly) ? monthly : '0',
              payDay,
            },
          ],
    [value, basis, rate, monthly, payDay],
  );
  const draft = {
    principal: /^\d+$/.test(principal) ? principal : '0',
    basisOn: basis,
    firstDueOn,
  };
  const ready = !!basis && !!today && draft.principal !== '0' && terms[0].monthlyPayment !== '0';
  // Past installments count as paid unless marked otherwise.
  const rows = ready ? installmentHistory(draft, terms, [], today, overrides, true) : [];
  const draftPayments: DebtPayment[] = rows
    .filter((r) => r.paid)
    .map((r) => ({
      id: r.scheduledOn,
      transactionId: '',
      paidOn: r.scheduledOn,
      principal: r.principal,
      interest: r.interest,
      fee: '0',
      kind: 'regular',
      scheduledOn: r.scheduledOn,
    }));
  const projection = ready
    ? projectDebt(
        {
          id: value?.id ?? 'draft',
          name,
          accountId: '',
          categoryId: '',
          version: 1,
          originalPrincipal: null,
          ...draft,
        },
        terms,
        draftPayments,
        today,
      )
    : null;
  const total =
    projection && ['amortizing', 'paid'].includes(projection.status)
      ? draftPayments.length + projection.schedule.length
      : null;
  const progress = ready ? installmentProgress(draft, terms, today, total) : null;
  const badRow = rows.find((r) => r.paid && r.amount === '0');
  // Only differences from the calculation are saved.
  const installments = Object.fromEntries(
    rows.flatMap((r) => {
      const o: HistoryOverride = {};
      if (!r.paid) o.paid = false;
      if (r.paid && r.amount !== r.expected) o.amount = r.amount;
      return Object.keys(o).length ? [[r.scheduledOn, o]] : [];
    }),
  );
  return (
    <Modal title={value ? '부채 · 할부 수정' : '부채 · 할부 추가'} onClose={onClose} wide>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (badRow) return;
          if (
            await run(
              '/api/debts',
              {
                debt: {
                  id: value?.id,
                  name,
                  principal,
                  originalPrincipal: original || null,
                  basisOn: basis,
                  accountId: method?.accountId ?? account,
                  categoryId: category,
                  paymentMethodId: method?.id ?? null,
                  firstDueOn: firstDueOn && firstDueOn > basis ? firstDueOn : null,
                  installments,
                },
                terms: {
                  effectiveFrom: value ? (termsChanged ? effective : today) : basis,
                  annualRatePct: rate,
                  monthlyPayment: monthly,
                  payDay,
                },
              },
              value?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <h3 className="form-section">기본 정보</h3>
        <label>
          부채 이름
          <input
            required
            maxLength={1000}
            value={name}
            placeholder="예: 주택담보대출, 노트북 12개월 할부"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          상환 방법
          <select value={methodId} onChange={(e) => setMethodId(e.target.value)}>
            <option value="">계좌에서 상환 (대출 · 자동이체)</option>
            {credit.map((m) => (
              <option key={m.id} value={m.id}>
                신용카드 할부 · {m.name}
                {m.archived ? ' (보관됨)' : ''}
              </option>
            ))}
          </select>
        </label>
        {method && (
          <p className="notice">
            {method.name} 할부금은 매달 카드 대금({method.payDay}일)에 함께 청구돼{' '}
            {data?.accounts.find((a) => a.id === method.accountId)?.name}에서 빠져요.
          </p>
        )}
        <div className="form-grid">
          {!method && (
            <label>
              상환 계좌
              <select required value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">선택</option>
                {data?.accounts
                  .filter((a) => !a.archived || a.id === account)
                  .map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            상환 카테고리
            <select required value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">선택</option>
              {data?.categories
                .filter((c) => c.kind === 'expense' && (!c.archived || c.id === category))
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        </div>

        <h3 className="form-section">원금</h3>
        <div className="form-grid">
          <label>
            {method ? '할부 원금' : '등록 원금'}
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={principal}
              onChange={(e) => setPrincipal(e.target.value)}
            />
          </label>
          <label>
            {method ? '구매일 (원금 기준일)' : '원금 기준일'}
            <input
              required
              type="date"
              max={today}
              value={basis}
              onChange={(e) => setBasis(e.target.value)}
            />
          </label>
        </div>
        <label>
          최초 대출액 (선택)
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            value={original}
            onChange={(e) => setOriginal(e.target.value)}
          />
        </label>
        <p className="item-meta">
          등록 원금은 기준일의 상환 전 원금이에요. 최초 대출액은 진행률 계산에만 쓰여요.
        </p>

        <h3 className="form-section">상환 조건</h3>
        <div className="form-grid">
          <label>
            연 이율 (%)
            <input
              required
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
            />
          </label>
          <label>
            월 납입액
            <input
              required
              inputMode="numeric"
              pattern="[0-9]+"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
            />
          </label>
        </div>
        {!value && (
          <div className="form-grid">
            <label>
              {method ? '할부 개월 수' : '상환 개월 수'} (선택)
              <input
                inputMode="numeric"
                pattern="[0-9]{1,3}"
                value={months}
                placeholder="예: 12"
                onChange={(e) => {
                  setMonths(e.target.value);
                  const next = installmentPayment(principal, rate, Number(e.target.value));
                  if (next) setMonthly(next);
                }}
              />
            </label>
            <p className="item-meta align-end">
              입력하면 월 납입액을 계산해요. 무이자 = 원금 ÷ 개월 수, 유이자 = 원리금균등 상환.
            </p>
          </div>
        )}
        <div className="form-grid">
          {method ? (
            <label>
              매월 상환일
              <input
                readOnly
                aria-readonly
                className="locked-input"
                value={`${method.payDay}일 · 카드 결제일`}
              />
            </label>
          ) : (
            <label>
              매월 상환일
              <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {Array.from({ length: 31 }, (_, i) => (
                  <option value={i + 1} key={i}>
                    {i + 1}일
                  </option>
                ))}
              </select>
            </label>
          )}
          {method && (
            <label>
              첫 청구일
              <input
                type="date"
                min={basis}
                value={firstDueOn ?? ''}
                onChange={(e) => setFirstDue(e.target.value)}
              />
            </label>
          )}
        </div>
        {method && (
          <p className="item-meta">
            카드로 할부하면 매월 상환일은 카드 결제일로 자동 설정되고 바꿀 수 없어요. 바꾸려면 계좌
            · 카드에서 카드 결제일을 수정해 주세요.
          </p>
        )}
        {value && termsChanged && (
          <label className="changed-terms">
            변경 조건 적용일
            <input
              required
              type="date"
              min={today}
              value={effective}
              onChange={(e) => setEffective(e.target.value)}
            />
            <span className="item-meta">
              바꾼 연 이율 · 월 납입액 · 상환일이 이 날짜 이후 회차부터 적용돼요. 이전 회차는 원래
              조건으로 계산해요.
            </span>
          </label>
        )}

        {progress && (
          <>
            <h3 className="form-section">상환 진행</h3>
            <div className="notice installment-progress" data-testid="debt-progress">
              {progress.passed > 0 ? (
                <>
                  현재 <strong>{progress.passed}회차</strong>까지 상환일이 지났어요
                  {progress.nextOn && (
                    <>
                      {' '}
                      · 다음 {progress.nextNo}회차 {progress.nextOn}
                    </>
                  )}
                </>
              ) : (
                <>아직 지난 상환일이 없어요 · 1회차 {progress.nextOn ?? '—'}</>
              )}
              {progress.total !== null && <> · 총 {progress.total}회차 예상</>}
            </div>
          </>
        )}
        {rows.length > 0 && (
          <section className="history-block" aria-label="지난 회차 납부 내역">
            <div className="row between">
              <h3>지난 회차 납부 내역</h3>
              <span className="item-meta">
                납부 {rows.filter((r) => r.paid).length}/{rows.length}회 ·{' '}
                {formatKrw(sumMoney(rows.filter((r) => r.paid).map((r) => r.amount)))}
              </span>
            </div>
            <p className="item-meta">
              지난 상환일은 계산한 금액을 낸 것으로 봐요. 이자 = 남은 원금 × 연 이율 ÷ 12, 나머지는
              원금. 실제와 다르면 금액을 눌러 고치고, 내지 않은 회차는 상태를 눌러 미지불로 바꿔
              주세요.
            </p>
            <div className="table-wrap">
              <table className="history-table">
                <thead>
                  <tr>
                    <th>회차</th>
                    <th>상환일</th>
                    <th className="amount">납부 금액</th>
                    <th className="amount">원금 · 이자</th>
                    <th className="amount">남은 원금</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.scheduledOn} className={r.paid ? '' : 'unpaid'}>
                      <td>{r.no}회차</td>
                      <td className="mono">{r.scheduledOn}</td>
                      <td className="amount">
                        {editingRow === r.scheduledOn ? (
                          <input
                            autoFocus
                            className="history-amount"
                            aria-label={`${r.no}회차 납부 금액`}
                            inputMode="numeric"
                            defaultValue={r.amount}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                (e.target as HTMLInputElement).blur();
                              }
                              if (e.key === 'Escape') setEditingRow(null);
                            }}
                            onBlur={(e) => {
                              const next = e.target.value.replace(/[^\d]/g, '');
                              if (next)
                                setOverrides({
                                  ...overrides,
                                  [r.scheduledOn]: {
                                    ...overrides[r.scheduledOn],
                                    amount: String(BigInt(next)),
                                  },
                                });
                              setEditingRow(null);
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            className="amount-button"
                            aria-label={`${r.no}회차 납부 금액 ${formatKrw(r.amount)} 수정`}
                            onClick={() => setEditingRow(r.scheduledOn)}
                          >
                            {formatKrw(r.amount)}
                          </button>
                        )}
                        {r.amount !== r.expected && (
                          <div className="item-meta">계산 {formatKrw(r.expected)}</div>
                        )}
                      </td>
                      <td className="amount item-meta">
                        {r.paid ? `${formatKrw(r.principal)} · ${formatKrw(r.interest)}` : '—'}
                      </td>
                      <td className="amount mono">{formatKrw(r.balanceAfter)}</td>
                      <td>
                        <button
                          type="button"
                          className={`status-toggle ${r.paid ? 'paid' : 'unpaid'}`}
                          aria-pressed={r.paid}
                          aria-label={`${r.no}회차 ${r.paid ? '지불 완료' : '미지불'}`}
                          onClick={() =>
                            setOverrides({
                              ...overrides,
                              [r.scheduledOn]: { ...overrides[r.scheduledOn], paid: !r.paid },
                            })
                          }
                        >
                          {r.paid ? '지불 완료' : '미지불'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {badRow && (
              <p role="alert" className="notice error">
                {badRow.no}회차 납부 금액을 입력해 주세요.
              </p>
            )}
            <p className="item-meta">
              이 표는 남은 원금과 회차 계산에만 쓰여요. 실제 돈은 지출의 카드 대금이나 계좌 이체로
              잡히므로 상환을 따로 기록하지 않아요.
            </p>
          </section>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            취소
          </button>
          <button disabled={busy || !!badRow} className="button primary">
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
