'use client';
import { useState } from 'react';
import { Plus, ChartNoAxesCombined } from 'lucide-react';
import { Modal } from '@/components/modal';
import { useMutation } from '@/lib/client-request';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import type { Holding, Instrument, InvestmentAccount } from '../types';
import { HoldingsForm, InvestmentAccountForm } from './holdings-form';
export const classLabels: Record<Instrument['assetClass'], string> = {
  kr_stock: '국내 주식',
  us_stock: '미국 주식',
  crypto: '코인',
};
import { decimalText } from '../format';
import { PortfolioView, type RefreshResult } from './portfolio-view';
export function InvestmentPage() {
  const { data, error, refresh } = useWorkspace(),
    { run, busy, error: mutationError } = useMutation();
  const accounts = (data?.investmentAccounts ?? []) as InvestmentAccount[],
    assets = (data?.instruments ?? []) as Instrument[],
    all = (data?.holdings ?? []) as Holding[];
  const [valuation, setValuation] = useState<RefreshResult | null>(null);
  const [selected, setSelected] = useState(''),
    [account, setAccount] = useState<InvestmentAccount | null | undefined>(),
    [editing, setEditing] = useState<Holding | null | undefined>(),
    [removing, setRemoving] = useState<Holding | null>(null);
  const selectedId = selected || accounts.find((a) => !a.archived)?.id || accounts[0]?.id || '',
    current = accounts.find((a) => a.id === selectedId),
    holdings = all.filter((h) => h.accountId === selectedId);
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">A CLEARER VIEW OF YOUR ASSETS</div>
          <h1>투자 자산</h1>
          <p className="muted">나의 보유 내역과 자산의 움직임을 차분하게.</p>
        </div>
        <button disabled={!data} className="button secondary" onClick={() => setAccount(null)}>
          <Plus size={16} />
          투자 계좌 추가
        </button>
      </div>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="toolbar">
        <div className="toolbar-group">
          <select
            aria-label="투자 계좌 선택"
            value={selectedId}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="" disabled>
              투자 계좌 선택
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.archived ? ' · 보관됨' : ''}
              </option>
            ))}
          </select>
          {current && (
            <button className="text-action" onClick={() => setAccount(current)}>
              계좌 수정
            </button>
          )}
        </div>
        <button
          className="button primary compact"
          disabled={!current || current.archived}
          onClick={() => setEditing(null)}
        >
          <Plus size={15} />
          보유 추가
        </button>
      </div>
      {!accounts.length && (
        <section className="card empty">
          <div className="empty-icon">
            <ChartNoAxesCombined />
          </div>
          <h2>나의 투자 계좌를 추가해 보세요</h2>
          <p>국내·미국 주식과 코인을 계좌별로 정리할 수 있어요.</p>
        </section>
      )}
      {current && (
        <>
          <PortfolioView
            accountId={selectedId}
            holdings={holdings}
            assets={assets}
            onValuation={setValuation}
          />
          <section className="card" data-testid="holdings-table">
            <div className="card-head">
              <h2>나의 보유 내역</h2>
              <span className="tag">{current.name}</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>종목</th>
                    <th className="amount">수량</th>
                    <th className="amount">평균 매수가</th>
                    <th className="amount">평가액</th>
                    <th>관리</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((h) => {
                    const asset = assets.find((i) => i.id === h.instrumentId);
                    return (
                      <tr key={h.id}>
                        <td>
                          <div className="item-name">{h.label ?? asset?.name ?? '등록 종목'}</div>
                          <div className="item-meta">
                            {asset?.code}
                            {asset?.assetClass === 'crypto' ? ` · ${asset.providerId}` : ''} ·{' '}
                            {asset ? classLabels[asset.assetClass] : ''} · {asset?.exchange}
                          </div>
                        </td>
                        <td className="amount">{decimalText(h.quantity)}</td>
                        <td className="amount">
                          {decimalText(h.averageCost)}{' '}
                          <span className="item-meta">{asset?.currency}</span>
                        </td>
                        <td className="amount">
                          {(() => {
                            const row = valuation?.valuation.rows.find((r) => r.holdingId === h.id);
                            return row?.valueKrw !== null && row?.valueKrw !== undefined
                              ? decimalText(row.valueKrw) + '원'
                              : row?.valueLocal !== null && row?.valueLocal !== undefined
                                ? decimalText(row.valueLocal) + ' ' + asset?.currency
                                : '—';
                          })()}
                        </td>
                        <td>
                          <div className="row">
                            <button className="text-action" onClick={() => setEditing(h)}>
                              보유 수정
                            </button>
                            <button className="text-action negative" onClick={() => setRemoving(h)}>
                              보유 삭제
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!holdings.length && (
                <div className="empty">
                  <h2>첫 종목을 등록해 보세요</h2>
                  <p>종목 코드와 실제 보유 수량·평균 매수가로 시작해요.</p>
                </div>
              )}
            </div>
          </section>
          <p className="muted section-gap">
            보유 수정은 현금 거래와 별개입니다. 코인은 CoinGecko의 종합 시세를 사용해요.
          </p>
        </>
      )}
      {account !== undefined && (
        <InvestmentAccountForm value={account ?? undefined} onClose={() => setAccount(undefined)} />
      )}{' '}
      {editing !== undefined && (
        <HoldingsForm
          value={editing ?? undefined}
          defaultAccountId={selectedId}
          onClose={() => setEditing(undefined)}
        />
      )}{' '}
      {removing && (
        <Modal title="보유 삭제" onClose={() => setRemoving(null)}>
          <p className="muted">이 보유 내역을 삭제합니다. 현금 거래는 별도로 유지됩니다.</p>
          {mutationError && (
            <p role="alert" className="notice error">
              {mutationError}
            </p>
          )}
          <div className="modal-actions">
            <button className="button secondary" onClick={() => setRemoving(null)}>
              취소
            </button>
            <button
              disabled={busy}
              className="button danger"
              onClick={async () => {
                if (
                  await run(
                    `/api/investments/holdings/${removing.id}`,
                    undefined,
                    removing.version,
                    'DELETE',
                  )
                ) {
                  await refresh();
                  setRemoving(null);
                }
              }}
            >
              보유 삭제 확정
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
