'use client';
import { useState } from 'react';
import { CreditCard, Landmark, Plus, Wallet } from 'lucide-react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { AccountForm } from '@/modules/ledger/ui/account-form';
import { methodKindLabels } from '@/modules/ledger/ui/quick-expense-dialog';
import { accountBalances } from '@/modules/ledger/calculate';
import { Decimal, formatKrw, sumMoney } from '@/modules/ledger/money';
import type { CashAccount, PaymentMethod } from '@/modules/ledger/types';
import { cardBills, type CardBill } from '../billing';
import { projectDebt } from '@/modules/debts/project';
import type { StoredDebt } from '@/modules/debts/types';
const kindIcons = { cash: Wallet, check: CreditCard, credit: CreditCard };
export function AccountsPage() {
  const { data, error } = useWorkspace();
  const [account, setAccount] = useState<CashAccount | null | undefined>(),
    [method, setMethod] = useState<PaymentMethod | null | undefined>();
  const methods = data?.paymentMethods ?? [];
  const today = data?.today ?? '',
    month = today.slice(0, 7);
  const balances = data ? accountBalances(data.accounts, data.transactions, today, methods) : {};
  const bills = data ? cardBills(methods, data.transactions) : [];
  // Card installments (부채 · 할부) are billed together with the purchases on the same pay day.
  const installments = ((data?.debts ?? []) as StoredDebt[]).flatMap((d) => {
    const card = methods.find((m) => m.id === d.paymentMethodId);
    if (!card) return [];
    return projectDebt(d, d.terms, d.payments, today)
      .items.filter((i) => i.dueOn > today)
      .map((i) => ({
        methodId: card.id,
        accountId: card.accountId,
        billOn: i.dueOn,
        amount: i.amount,
      }));
  });
  const upcoming: (CardBill & { installmentKrw: string })[] = (() => {
    const map = new Map<string, CardBill & { installmentKrw: string }>();
    for (const b of bills.filter((b) => b.billOn > today))
      map.set(`${b.methodId}:${b.billOn}`, { ...b, installmentKrw: '0' });
    for (const i of installments) {
      const key = `${i.methodId}:${i.billOn}`;
      const bill = map.get(key) ?? {
        methodId: i.methodId,
        accountId: i.accountId,
        billOn: i.billOn,
        closeOn: '',
        amount: '0',
        count: 0,
        installmentKrw: '0',
      };
      bill.amount = sumMoney([bill.amount, i.amount]);
      bill.installmentKrw = sumMoney([bill.installmentKrw, i.amount]);
      map.set(key, bill);
    }
    return [...map.values()]
      .filter((b) => b.amount !== '0')
      .toSorted((a, b) => a.billOn.localeCompare(b.billOn));
  })();
  const usage = (id: string) =>
    sumMoney(
      (data?.transactions ?? [])
        .filter((t) => t.paymentMethodId === id && t.occurredOn.startsWith(month + '-'))
        .map((t) => new Decimal(t.amount).mul(t.kind === 'refund' ? -1 : 1).toFixed(0)),
    );
  const accountName = (id: string) => data?.accounts.find((a) => a.id === id)?.name ?? '—';
  const active = data?.accounts.filter((a) => !a.archived) ?? [];
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>계좌 · 카드</h1>
          <p className="muted">통장과, 그 통장에서 돈이 나가는 카드·현금을 함께 정리해요.</p>
        </div>
        <div className="row">
          <button className="button secondary" disabled={!data} onClick={() => setAccount(null)}>
            <Plus size={15} />
            계좌 추가
          </button>
          <button
            className="button primary"
            disabled={!data || !active.length}
            onClick={() => setMethod(null)}
          >
            <Plus size={15} />
            카드 · 현금 추가
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <section className="card">
        <div className="card-head">
          <h2>계좌</h2>
          <span className="tag">
            잔액 합계 {formatKrw(sumMoney(active.map((a) => balances[a.id] ?? '0')))}
          </span>
        </div>
        <div className="account-grid card-body">
          {active.map((a) => {
            const linked = methods.filter((m) => m.accountId === a.id && !m.archived);
            const due = upcoming.filter((b) => b.accountId === a.id);
            return (
              <button key={a.id} className="account-card" onClick={() => setAccount(a)}>
                <span className="row between">
                  <span className="item-icon">
                    {a.kind === 'cash' ? <Wallet size={17} /> : <Landmark size={17} />}
                  </span>
                  <span className="tag">{a.kind === 'cash' ? '현금' : '은행 계좌'}</span>
                </span>
                <strong className="item-name">{a.name}</strong>
                <span className="account-balance mono">{formatKrw(balances[a.id] ?? '0')}</span>
                <span className="item-meta">
                  {linked.length
                    ? linked.map((m) => `${methodKindLabels[m.kind]} ${m.name}`).join(' · ')
                    : '연결된 카드 없음'}
                </span>
                {due.length > 0 && (
                  <span className="item-meta warning-text">
                    카드 대금 예정 {formatKrw(sumMoney(due.map((b) => b.amount)))}
                  </span>
                )}
              </button>
            );
          })}
          {!active.length && <p className="muted">먼저 생활비 통장 같은 계좌를 추가해 주세요.</p>}
        </div>
      </section>
      <section className="card section-gap">
        <div className="card-head">
          <div>
            <h2>카드 · 현금</h2>
            <p className="item-meta">
              체크카드·현금은 쓴 날 바로, 신용카드는 결제일에 연결 계좌에서 빠지는 것으로 계산해요.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>이름</th>
                <th>종류</th>
                <th>연결 계좌</th>
                <th className="amount">이번 달 사용</th>
                <th>다음 결제</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => {
                const Icon = kindIcons[m.kind];
                const next = upcoming.find((b) => b.methodId === m.id);
                return (
                  <tr key={m.id} className={m.archived ? 'muted' : ''}>
                    <td>
                      <span className="row">
                        <Icon size={15} />
                        <span className="item-name">{m.name}</span>
                        {m.archived && <span className="tag">보관됨</span>}
                      </span>
                    </td>
                    <td>
                      {methodKindLabels[m.kind]}
                      {m.kind === 'credit' && (
                        <div className="item-meta">
                          {m.closingDay === 31 ? '말일' : `${m.closingDay}일`} 마감 · {m.payDay}일
                          결제
                        </div>
                      )}
                    </td>
                    <td>{accountName(m.accountId)}</td>
                    <td className="amount">{formatKrw(usage(m.id))}</td>
                    <td>
                      {m.kind === 'credit'
                        ? next
                          ? `${next.billOn} · ${formatKrw(next.amount)}`
                          : '청구 예정 없음'
                        : '쓴 날 바로'}
                    </td>
                    <td>
                      <button className="text-action" onClick={() => setMethod(m)}>
                        수정
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!methods.length && (
            <div className="empty">
              <div className="empty-icon">
                <CreditCard />
              </div>
              <h2>쓰는 카드를 등록해 보세요</h2>
              <p>
                지출을 기록할 때 어떤 카드로 썼는지 고를 수 있고, 신용카드 대금이 언제 빠질지 미리
                보여요.
              </p>
            </div>
          )}
        </div>
      </section>
      {upcoming.length > 0 && (
        <section className="card section-gap">
          <div className="card-head">
            <h2>신용카드 결제 예정</h2>
          </div>
          <div className="card-body">
            {upcoming.map((b) => (
              <div className="list-row" key={`${b.methodId}:${b.billOn}`}>
                <div>
                  <div className="item-name">{methods.find((m) => m.id === b.methodId)?.name}</div>
                  <div className="item-meta">
                    {b.billOn} 결제 · {accountName(b.accountId)}
                    {b.count > 0 ? ` · ${b.closeOn} 마감분 ${b.count}건` : ''}
                    {b.installmentKrw !== '0' ? ` · 할부 ${formatKrw(b.installmentKrw)} 포함` : ''}
                  </div>
                </div>
                <strong className="mono">{formatKrw(b.amount)}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      {account !== undefined && (
        <AccountForm value={account ?? undefined} onClose={() => setAccount(undefined)} />
      )}
      {method !== undefined && (
        <PaymentMethodForm value={method ?? undefined} onClose={() => setMethod(undefined)} />
      )}
    </div>
  );
}
function PaymentMethodForm({ value, onClose }: { value?: PaymentMethod; onClose: () => void }) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const accounts = data?.accounts.filter((a) => !a.archived || a.id === value?.accountId) ?? [];
  const [name, setName] = useState(value?.name ?? ''),
    [kind, setKind] = useState<PaymentMethod['kind']>(value?.kind ?? 'credit'),
    [accountId, setAccountId] = useState(value?.accountId ?? accounts[0]?.id ?? ''),
    [closingDay, setClosingDay] = useState(value?.closingDay ?? 31),
    [payDay, setPayDay] = useState(value?.payDay ?? 14),
    [archived, setArchived] = useState(value?.archived ?? false);
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <Modal title={value ? '카드 · 현금 수정' : '카드 · 현금 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/payment-methods',
              {
                id: value?.id,
                name,
                kind,
                accountId,
                closingDay: kind === 'credit' ? closingDay : null,
                payDay: kind === 'credit' ? payDay : null,
                archived,
              },
              value?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <label>
          종류
          <select
            value={kind}
            disabled={!!value}
            onChange={(e) => setKind(e.target.value as PaymentMethod['kind'])}
          >
            <option value="credit">신용카드</option>
            <option value="check">체크카드</option>
            <option value="cash">현금</option>
          </select>
        </label>
        <label>
          이름
          <input
            required
            maxLength={40}
            value={name}
            placeholder={kind === 'cash' ? '예: 지갑 현금' : '예: 신한 Deep Dream'}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {kind === 'credit'
            ? '카드 대금이 빠지는 계좌'
            : kind === 'cash'
              ? '현금 계좌'
              : '연결 계좌'}
          <select required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {kind === 'cash' && !accounts.some((a) => a.kind === 'cash') && (
          <p className="muted">
            현금은 ‘현금’ 종류의 계좌를 만들어 연결하면 지갑 잔액도 따로 볼 수 있어요.
          </p>
        )}
        {kind === 'credit' && (
          <>
            <div className="form-grid">
              <label>
                이용 마감일
                <select value={closingDay} onChange={(e) => setClosingDay(Number(e.target.value))}>
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {d === 31 ? '말일' : `${d}일`}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                결제일
                <select value={payDay} onChange={(e) => setPayDay(Number(e.target.value))}>
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {d}일
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="muted">
              마감일까지 쓴 금액이 그다음 결제일에 한꺼번에 빠져요. 예: 말일 마감 · 14일 결제면 10월
              사용분이 11월 14일에 빠져요.
            </p>
          </>
        )}
        {value && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            보관 (더 이상 쓰지 않음 · 지난 기록은 유지)
          </label>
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
          <button disabled={busy} className="button primary">
            {busy ? '저장 중…' : '저장'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
