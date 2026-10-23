'use client';
import Link from 'next/link';
import { useState } from 'react';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  SlidersHorizontal,
  FileSpreadsheet,
} from 'lucide-react';
import { ImportDialog } from '@/modules/imports/ui/import-dialog';
import { useLedger, useWorkspace } from './use-ledger';
import { formatKrw } from '../money';
import { accountBalances } from '../calculate';
import type { CashAccount, Category, Transaction, SavedEntry } from '../types';
import { AccountForm } from './account-form';
import { CategoryForm, pendingDeleted } from './category-form';
import { CategorySettings } from './category-settings';
import { QuickExpenseDialog, kindLabels, methodKindLabels } from './quick-expense-dialog';
import { formatForeign } from '@/modules/fx/currency';
import { useMutation } from '@/lib/client-request';
export function LedgerStats({ month }: { month: string }) {
  const { snapshot } = useLedger(month);
  return (
    <div className="stat-grid">
      <div className="card stat highlight">
        <div className="stat-label">
          <Wallet size={15} />
          현재 현금 잔액
        </div>
        <div className="stat-value" data-testid="cash-balance">
          {snapshot ? formatKrw(snapshot.totals.cashKrw) : '—'}
        </div>
        <div className="stat-foot">기준 잔액 + 실제 입출금</div>
      </div>
      <div className="card stat">
        <div className="stat-label">
          <ArrowUpRight size={15} />
          이번 달 수입
        </div>
        <div className="stat-value">{snapshot ? formatKrw(snapshot.totals.incomeKrw) : '—'}</div>
        <div className="stat-foot">선택한 달의 실제 수입</div>
      </div>
      <div className="card stat">
        <div className="stat-label">
          <ArrowDownLeft size={15} />
          이번 달 지출
        </div>
        <div className="stat-value" data-testid="month-expense">
          {snapshot ? formatKrw(snapshot.totals.expenseKrw) : '—'}
        </div>
        <div className="stat-foot">환불을 차감한 순지출</div>
      </div>
    </div>
  );
}
export function LedgerPage() {
  const { data, error, refresh } = useWorkspace();
  const [month, setMonth] = useState(''),
    [categoryFilter, setCategoryFilter] = useState(''),
    [accountFilter, setAccountFilter] = useState(''),
    [account, setAccount] = useState<CashAccount | null | undefined>(),
    [category, setCategory] = useState<Category | null | undefined>(),
    [adding, setAdding] = useState(false),
    [importing, setImporting] = useState(false),
    [edit, setEdit] = useState<Transaction | null>(null),
    [refund, setRefund] = useState<Transaction | null>(null),
    [remove, setRemove] = useState<Transaction | null>(null);
  const { run, busy, error: mutationError } = useMutation();
  async function saved(_result: SavedEntry) {
    await refresh();
    setEdit(null);
    setRefund(null);
  }
  const currentMonth = month || data?.today.slice(0, 7) || '';
  const rows =
    data?.transactions
      .filter(
        (t) =>
          t.occurredOn.startsWith(currentMonth) &&
          (!categoryFilter || t.categoryId === categoryFilter) &&
          (!accountFilter || t.accountId === accountFilter || t.toAccountId === accountFilter),
      )
      .toSorted((a, b) => b.occurredOn.localeCompare(a.occurredOn)) ?? [];
  const balances = data
    ? accountBalances(data.accounts, data.transactions, data.today, data.paymentMethods ?? [])
    : {};
  const categoryName = (id: string | null) => {
    const c = data?.categories.find((x) => x.id === id);
    return c ? `${c.name}${c.archived ? ' (삭제됨)' : ''}` : null;
  };
  const deleted = data ? pendingDeleted(data.categories, data.transactions, 'expense') : [];
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>지출</h1>
          <p className="muted">한 번의 기록으로, 나의 돈이 더 선명하게.</p>
        </div>
        <div className="row">
          <button className="button secondary" disabled={!data} onClick={() => setAccount(null)}>
            <Plus size={15} />
            계좌 추가
          </button>
          <button className="button primary" disabled={!data} onClick={() => setImporting(true)}>
            <FileSpreadsheet size={15} />
            엑셀 업로드
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <LedgerStats month={currentMonth} />
      <div className="toolbar">
        <div className="toolbar-group">
          {data?.accounts
            .filter((a) => !a.archived)
            .map((a) => (
              <button key={a.id} className="account-chip" onClick={() => setAccount(a)}>
                {a.name}
                <strong>{formatKrw(balances[a.id] ?? '0')}</strong>
                <SlidersHorizontal size={12} />
              </button>
            ))}
        </div>
      </div>
      <section className="card">
        <div className="card-head">
          <h2>
            거래 내역 <span className="muted">{rows.length}</span>
          </h2>
          <div className="toolbar-group">
            <input
              aria-label="조회 월"
              type="month"
              value={currentMonth}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
        </div>
        <div className="toolbar table-toolbar">
          <div className="toolbar-group">
            <select
              aria-label="카테고리 필터"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">모든 카테고리</option>
              {data?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.archived ? ' (삭제됨)' : ''}
                </option>
              ))}
            </select>
            <select
              aria-label="계좌 필터"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
            >
              <option value="">모든 계좌</option>
              {data?.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>날짜</th>
                <th>내용</th>
                <th>계좌</th>
                <th className="amount">금액</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td>{t.occurredOn.slice(5)}</td>
                  <td>
                    <div className="item-name">
                      {categoryName(t.categoryId) ?? kindLabels[t.kind]}
                    </div>
                    <div className="item-meta">
                      {kindLabels[t.kind]}
                      {t.memo ? ` · ${t.memo}` : ''}
                    </div>
                  </td>
                  <td>
                    {data?.accounts.find((a) => a.id === t.accountId)?.name}
                    {(() => {
                      const m = data?.paymentMethods?.find((x) => x.id === t.paymentMethodId);
                      return m ? (
                        <div className="item-meta">
                          {methodKindLabels[m.kind]} · {m.name}
                        </div>
                      ) : null;
                    })()}
                  </td>
                  <td
                    className={`amount ${t.kind === 'income' || t.kind === 'refund' ? 'positive' : ''}`}
                  >
                    {formatKrw(t.amount)}
                    {t.currency && t.foreignAmount && (
                      <div className="item-meta">{formatForeign(t.currency, t.foreignAmount)}</div>
                    )}
                  </td>
                  <td>
                    <div className="row">
                      <>
                        {t.kind === 'debt_payment' ? (
                          <Link href="/debts" className="text-action">
                            상환 수정
                          </Link>
                        ) : (
                          <button className="text-action" onClick={() => setEdit(t)}>
                            수정
                          </button>
                        )}
                      </>
                      {t.kind === 'expense' && (
                        <button className="text-action" onClick={() => setRefund(t)}>
                          환불
                        </button>
                      )}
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
              <h2>아직 기록이 없어요</h2>
              <p>오른쪽 위 ‘지출 추가’에서 첫 기록을 남겨 보세요.</p>
            </div>
          )}
        </div>
      </section>
      <section className="card section-gap">
        <div className="card-head">
          <h2>지출 카테고리</h2>
          <button
            className="text-action"
            aria-label="지출 카테고리 추가"
            onClick={() => setAdding(true)}
          >
            <Plus size={12} />
            카테고리 추가
          </button>
        </div>
        <div className="card-body category-choices">
          {data?.categories
            .filter((c) => !c.archived && c.kind === 'expense')
            .map((c) => (
              <button
                key={c.id}
                className="category-choice"
                aria-label={`${c.name} 카테고리 편집`}
                onClick={() => setCategory(c)}
              >
                {c.name}
                {c.essential && <span className="tag green tag-inline">필수</span>}
                {c.favorite && <span className="favorite-mark">★</span>}
              </button>
            ))}
          {deleted.map(({ category: c, count }) => (
            <span
              key={c.id}
              className="category-choice deleted"
              title="카테고리 추가에서 되살릴 수 있어요"
            >
              {c.name} (삭제됨) · {count}건
            </span>
          ))}
          {!data?.categories.length && (
            <p className="muted">자주 사용하는 카테고리를 추가하면 더 빠르게 기록할 수 있어요.</p>
          )}
        </div>
      </section>
      {data?.accounts.some((a) => a.archived) && (
        <details className="inline-details">
          <summary>보관된 계좌</summary>
          {data.accounts
            .filter((a) => a.archived)
            .map((a) => (
              <button key={a.id} className="button secondary" onClick={() => setAccount(a)}>
                {a.name}
              </button>
            ))}
        </details>
      )}
      {account !== undefined && (
        <AccountForm value={account ?? undefined} onClose={() => setAccount(undefined)} />
      )}{' '}
      {adding && <CategoryForm kind="expense" onClose={() => setAdding(false)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
      {category && (
        <CategorySettings
          category={category}
          month={currentMonth}
          onClose={() => setCategory(undefined)}
        />
      )}{' '}
      {(edit || refund) && (
        <QuickExpenseDialog
          value={edit ?? undefined}
          refundOf={refund ?? undefined}
          onClose={() => {
            setEdit(null);
            setRefund(null);
          }}
          onSaved={saved}
        />
      )}{' '}
      {remove && (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-label="거래 삭제">
            <h2>이 기록을 삭제할까요?</h2>
            <p className="muted section-gap">삭제하면 현금 잔액과 월 통계에 바로 반영됩니다.</p>
            {mutationError && (
              <p role="alert" className="notice error">
                {mutationError}
              </p>
            )}
            <div className="modal-actions">
              <button className="button secondary" onClick={() => setRemove(null)}>
                취소
              </button>
              <button
                disabled={busy}
                className="button danger"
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
          </section>
        </div>
      )}
    </div>
  );
}
