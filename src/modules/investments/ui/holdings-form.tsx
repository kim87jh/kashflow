'use client';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { useMutation } from '@/lib/client-request';
import type { Holding, Instrument, InvestmentAccount } from '../types';
export function InvestmentAccountForm({
  value,
  onClose,
}: {
  value?: InvestmentAccount;
  onClose: () => void;
}) {
  const { refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const [name, setName] = useState(value?.name ?? ''),
    [kind, setKind] = useState(value?.kind ?? 'brokerage'),
    [archived, setArchived] = useState(value?.archived ?? false);
  return (
    <Modal title={value ? '투자 계좌 수정' : '투자 계좌 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/investments/accounts',
              { id: value?.id, name, kind, archived },
              value?.version,
            )
          ) {
            await refresh();
            onClose();
          }
        }}
      >
        <label>
          계좌 이름
          <input
            required
            maxLength={1000}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 나의 증권, 코인 거래소"
          />
        </label>
        <label>
          계좌 종류
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as InvestmentAccount['kind'])}
          >
            <option value="brokerage">증권 계좌</option>
            <option value="exchange">코인 거래소</option>
          </select>
        </label>
        <p className="muted">
          보유 내역을 모아 보는 표시용 계좌입니다. 수량과 평균 매수가는 직접 등록해요.
        </p>
        {value && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            계좌 보관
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
export function HoldingsForm({
  value,
  defaultAccountId,
  onClose,
}: {
  value?: Holding;
  defaultAccountId: string;
  onClose: () => void;
}) {
  const { data, refresh } = useWorkspace(),
    { run, busy, error } = useMutation();
  const assets = (data?.instruments ?? []) as Instrument[],
    accounts = (data?.investmentAccounts ?? []) as InvestmentAccount[],
    existing = assets.find((i) => i.id === value?.instrumentId);
  const [accountId, setAccount] = useState(value?.accountId ?? defaultAccountId),
    [assetClass, setClass] = useState<Instrument['assetClass']>(existing?.assetClass ?? 'kr_stock'),
    [exchange, setExchange] = useState(existing?.exchange ?? 'KOSPI'),
    [code, setCode] = useState(existing?.code ?? ''),
    [providerId, setProvider] = useState(existing?.providerId ?? ''),
    [name, setName] = useState(value?.label ?? existing?.name ?? ''),
    [quantity, setQuantity] = useState(value?.quantity ?? ''),
    [cost, setCost] = useState(value?.averageCost ?? ''),
    [currency, setCurrency] = useState<Instrument['currency']>(existing?.currency ?? 'KRW');
  return (
    <Modal title={value ? '보유 수정' : '보유 추가'} onClose={onClose}>
      <form
        className="form-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              '/api/investments/holdings',
              {
                id: value?.id,
                accountId,
                quantity,
                averageCost: cost,
                label: name || null,
                instrument: {
                  assetClass,
                  exchange,
                  code: code.toUpperCase(),
                  providerId:
                    assetClass === 'crypto'
                      ? providerId.toLowerCase()
                      : providerId.toUpperCase() || code.toUpperCase(),
                  name: name || code.toUpperCase(),
                  currency,
                  newsAliases: name ? [name] : [],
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
        <div className="form-grid">
          <label>
            투자 계좌
            <select required value={accountId} onChange={(e) => setAccount(e.target.value)}>
              {accounts
                .filter((a) => !a.archived || a.id === value?.accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            자산 종류
            <select
              value={assetClass}
              onChange={(e) => {
                const next = e.target.value as Instrument['assetClass'];
                setClass(next);
                setExchange(
                  next === 'crypto' ? 'COINGECKO' : next === 'us_stock' ? 'NASDAQ' : 'KOSPI',
                );
                setCurrency(next === 'us_stock' ? 'USD' : 'KRW');
                setCode('');
                setProvider('');
              }}
            >
              <option value="kr_stock">국내 주식</option>
              <option value="us_stock">미국 주식</option>
              <option value="crypto">코인</option>
            </select>
          </label>
        </div>
        <div className="form-grid">
          <label>
            거래소
            <select value={exchange} onChange={(e) => setExchange(e.target.value)}>
              {(assetClass === 'kr_stock'
                ? ['KOSPI', 'KOSDAQ']
                : assetClass === 'us_stock'
                  ? ['NASDAQ', 'NYSE', 'AMEX']
                  : ['COINGECKO']
              ).map((v) => (
                <option value={v} key={v}>
                  {v === 'COINGECKO' ? 'CoinGecko 종합 시세' : v}
                </option>
              ))}
            </select>
          </label>
          <label>
            종목 코드
            <input
              required
              value={code}
              maxLength={30}
              onChange={(e) => {
                setCode(e.target.value);
                if (assetClass !== 'crypto') setProvider(e.target.value);
              }}
              placeholder={
                assetClass === 'kr_stock' ? '005930' : assetClass === 'us_stock' ? 'AAPL' : 'BTC'
              }
            />
          </label>
        </div>
        {assetClass === 'crypto' && (
          <label>
            CoinGecko ID
            <input
              required
              maxLength={100}
              value={providerId}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="예: bitcoin, ethereum"
            />
          </label>
        )}
        <label>
          표시 이름
          <input
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 삼성전자, Apple, 비트코인"
          />
        </label>
        <div className="form-grid">
          <label>
            보유 수량
            <input
              required
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="0"
            />
          </label>
          <label>
            평균 매수가 ({currency})
            <input
              required
              inputMode="decimal"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              placeholder="0"
            />
          </label>
        </div>
        {assetClass === 'crypto' && (
          <label>
            매수가 · 시세 통화
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Instrument['currency'])}
            >
              <option value="KRW">원화 KRW</option>
              <option value="USD">달러 USD</option>
            </select>
          </label>
        )}
        {assetClass === 'us_stock' && (
          <details className="inline-details">
            <summary>시세 코드 설정</summary>
            <div>
              <label>
                한국투자증권 시세 코드
                <input
                  value={providerId}
                  onChange={(e) => setProvider(e.target.value)}
                  placeholder={code}
                />
              </label>
            </div>
          </details>
        )}
        <p className="notice">
          {currency === 'USD'
            ? '평균 매수가는 달러로 입력해 주세요. 원화 평가는 조회 시점의 기준환율을 사용합니다.'
            : '수량은 소수점 18자리, 평균 매수가는 소수점 12자리까지 보존합니다.'}
        </p>
        <p className="muted">
          보유 수정과 현금 이동은 별도로 기록해요. 투자 입출금은 지출 추가의 거래 종류에서 기록할 수
          있어요.
        </p>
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
