'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { requestJson } from '@/lib/client-request';
import { Decimal, formatKrw } from '@/modules/ledger/money';
import { NewsList } from '@/modules/news/ui/news-list';
import type { MarketRefresh } from '@/modules/market/types';
import type { Holding, Instrument, PortfolioValuation } from '../types';
import { decimalText } from '../format';
import { ValuationChart } from './valuation-chart';
export type RefreshResult = {
  holdingVersions: string;
  valuation: PortfolioValuation;
  market: MarketRefresh;
  snapshot: { status: string; message?: string };
};
const D = Decimal.clone({ precision: 120 });
export function PortfolioView({
  accountId,
  holdings,
  assets,
  onValuation,
}: {
  accountId: string;
  holdings: Holding[];
  assets: Instrument[];
  onValuation: (r: RefreshResult | null) => void;
}) {
  const key = holdings
      .map((h) => `${h.id}:${h.version}`)
      .sort()
      .join(','),
    current = useRef({ accountId, key });
  current.current = { accountId, key };
  const [result, setResult] = useState<RefreshResult | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [auto, setAuto] = useState(false),
    [history, setHistory] = useState<Array<{ date: string; totalKrw: string }>>([]),
    [news, setNews] = useState(''),
    [clock, setClock] = useState(Date.now());
  const seq = useRef(0),
    abort = useRef<AbortController | null>(null),
    notify = useRef(onValuation);
  notify.current = onValuation;
  const refresh = useCallback(async () => {
    if (document.visibilityState === 'hidden') return;
    const token = ++seq.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    const expected = current.current;
    try {
      const next = await requestJson<RefreshResult>(
        `/api/investments/${expected.accountId}/refresh`,
        { method: 'POST', signal: controller.signal },
      );
      if (
        seq.current !== token ||
        current.current.accountId !== expected.accountId ||
        current.current.key !== expected.key
      )
        return;
      if (next.holdingVersions !== expected.key) {
        setError('보유 내역이 변경되었습니다. 최신 내역으로 다시 조회해 주세요.');
        return;
      }
      setResult(next);
      notify.current(next);
      if (next.snapshot.status === 'conflict')
        setError('보유 내역 또는 조회 시각이 변경되어 이력을 보존했습니다. 다시 조회해 주세요.');
      const rows = await requestJson<Array<{ date: string; totalKrw: string }>>(
        `/api/investments/${expected.accountId}/history`,
        { signal: controller.signal },
      );
      if (seq.current === token) setHistory(rows);
    } catch (e) {
      if (!controller.signal.aborted && seq.current === token)
        setError(e instanceof Error ? e.message : '시세를 불러오지 못했습니다.');
    } finally {
      if (seq.current === token) setBusy(false);
    }
  }, []);
  useEffect(() => {
    setResult(null);
    notify.current(null);
    setHistory([]);
    setNews('');
    void refresh();
    return () => {
      ++seq.current;
      abort.current?.abort();
    };
  }, [accountId, key, refresh]);
  useEffect(() => {
    if (!auto) return;
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = setInterval(tick, 60000);
    const visible = () => {
      if (document.visibilityState === 'visible') tick();
      else {
        ++seq.current;
        abort.current?.abort();
        setBusy(false);
      }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [auto, refresh]);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const errors = result ? Object.values(result.market.errors) : [],
    valuation = result?.valuation,
    prices = result?.market.quotes ?? [],
    waiting = !!result?.market.nextAllowedAt && Date.parse(result.market.nextAllowedAt) > clock;
  let pnl = new D(0);
  if (valuation?.complete)
    for (const row of valuation.rows) {
      const h = holdings.find((h) => h.id === row.holdingId),
        asset = assets.find((a) => a.id === h?.instrumentId);
      if (row.pnlLocal !== null)
        pnl = pnl.plus(
          new D(row.pnlLocal).mul(
            asset?.currency === 'USD' ? (result?.market.fx?.rate ?? '0') : '1',
          ),
        );
    }
  return (
    <>
      <div className="toolbar section-gap">
        <div className="toolbar-group">
          <button
            className="button secondary"
            disabled={busy || waiting}
            onClick={() => void refresh()}
          >
            <RefreshCw size={15} className={busy ? 'spinning' : ''} />
            {busy ? '조회 중…' : '시세 새로고침'}
          </button>
          <label className="checkbox-label">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            60초 자동 갱신
          </label>
        </div>
        <span className="muted">
          {result
            ? `최근 시도 ${new Date(result.market.fetchedAt).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' })}`
            : '아직 조회된 시세가 없어요.'}
        </span>
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {result && (prices.some((q) => q.stale) || result.market.fx?.stale) && (
        <p className="notice warning section-gap" role="status">
          이전 조회값으로 평가하고 있어요. 가격·환율의 마지막 성공 시각을 확인해 주세요. 새 평가
          이력은 저장하지 않습니다.
        </p>
      )}
      {errors.map((e, i) => (
        <p key={i} className="notice section-gap" role="status">
          {e.message}
          {e.retryAt &&
            ` · 재시도 ${new Date(e.retryAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`}
        </p>
      ))}
      {result && !prices.length && holdings.some((h) => h.quantity !== '0') && (
        <p className="notice section-gap">
          <strong>시세 연결이 필요해요.</strong> 연결 상태를 확인하고 다시 조회해 주세요.
        </p>
      )}
      {result?.snapshot.message && <p className="notice">{result.snapshot.message}</p>}
      <div className="stat-grid">
        <section className="card stat">
          <div className="stat-label">계좌 평가액</div>
          <div className="stat-value" data-testid="portfolio-total">
            {valuation?.complete && valuation.totalKrw !== null
              ? formatKrw(valuation.totalKrw)
              : '—'}
          </div>
          <div className="stat-foot">
            {valuation && !valuation.complete
              ? `확인된 부분 평가액 ${formatKrw(valuation.partialKrw)}`
              : '전체 보유 내역 · 현재 환율 환산'}
          </div>
        </section>
        <section className="card stat">
          <div className="stat-label">평가손익</div>
          <div
            className={'stat-value ' + (pnl.isNegative() ? 'negative' : 'positive')}
            data-testid="portfolio-pnl"
          >
            {valuation?.complete ? formatKrw(pnl.toFixed(0)) : '—'}
          </div>
          <div className="stat-foot">현지 매수가 기준 · 현재 환율 환산</div>
        </section>
        <section className="card stat">
          <div className="stat-label">등록 종목</div>
          <div className="stat-value">
            {holdings.length}
            <small>개</small>
          </div>
          <div className="stat-foot">
            {result?.snapshot.status === 'saved'
              ? '오늘의 평가 이력 저장됨'
              : '완전한 평가만 이력에 저장'}
          </div>
        </section>
      </div>
      {result?.market.fx && (
        <p className="muted">
          {result.market.fx.referenceDate} 기준환율 · 1 USD = {decimalText(result.market.fx.rate)}{' '}
          KRW · {result.market.fx.provider} · {result.market.fx.stale ? '이전 환율 · ' : ''}마지막
          성공 조회{' '}
          {new Date(result.market.fx.fetchedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
        </p>
      )}
      {prices.length > 0 && (
        <details className="inline-details">
          <summary>가격과 변동 기준 보기</summary>
          <ul>
            {prices.map((q) => (
              <li key={q.instrumentId}>
                {assets.find((a) => a.id === q.instrumentId)?.name} · {decimalText(q.price)}{' '}
                {q.currency} · {q.changePeriod === '24h' ? '24시간 대비' : '전일 종가 대비'}{' '}
                {q.changePct === null ? '—' : decimalText(q.changePct) + '%'} · {q.provider} ·{' '}
                {q.stale ? '이전 가격 · ' : ''}마지막 성공 조회{' '}
                {new Date(q.fetchedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} ·{' '}
                {q.asOf
                  ? new Date(q.asOf).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
                  : '시세 기준 시각 미제공'}{' '}
                ·{' '}
                {q.delayed === null
                  ? '지연 여부 미제공'
                  : q.delayed
                    ? '지연 시세'
                    : '제공처 현재가'}
              </li>
            ))}
          </ul>
        </details>
      )}
      <ValuationChart history={history} />
      {holdings.length > 0 && (
        <section className="card section-gap">
          <div className="card-head">
            <h2>보유 종목 소식</h2>
            <select
              aria-label="뉴스 종목"
              value={news || holdings[0]?.instrumentId}
              onChange={(e) => setNews(e.target.value)}
            >
              {holdings.map((h) => (
                <option key={h.id} value={h.instrumentId}>
                  {h.label ?? assets.find((a) => a.id === h.instrumentId)?.name}
                </option>
              ))}
            </select>
          </div>
          <div className="card-body">
            <NewsList instrumentId={news || holdings[0].instrumentId} />
          </div>
        </section>
      )}
    </>
  );
}
