import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { getKisToken, resetKisToken } from '@/modules/market/server/kis-token';
import { kisProvider } from '@/modules/market/server/kis';
import { coingeckoProvider } from '@/modules/market/server/coingecko';
import { getFx } from '@/modules/market/server/frankfurter';
import { resetProviderTransport, parseProviderJson } from '@/modules/market/server/transport';
import { refreshMarket } from '@/modules/market/server/refresh';
import { clearMarketCache } from '@/modules/market/cache';
import { getHoldings } from '@/modules/investments/server/holdings';
import { instrument, holding } from '../support/investment-fixtures';
import type { SessionContext } from '@/lib/auth';
vi.mock('@/modules/investments/server/holdings', () => ({ getHoldings: vi.fn() }));
const now = new Date('2026-10-20T00:00:00Z'),
  signal = () => new AbortController().signal;
const fixture = (name: string) =>
  new Response(readFileSync(`tests/fixtures/providers/${name}.json`, 'utf8'), {
    headers: { 'content-type': 'application/json' },
  });
const token = () =>
  new Response(
    JSON.stringify({ access_token: 'unit-token', token_type: 'Bearer', expires_in: 86400 }),
  );
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  clearMarketCache();
  resetKisToken();
  resetProviderTransport();
  vi.stubEnv('KIS_APP_KEY', 'unit-key');
  vi.stubEnv('KIS_APP_SECRET', 'unit-secret');
  vi.stubEnv('COINGECKO_DEMO_API_KEY', 'unit-demo');
  vi.mocked(getHoldings).mockResolvedValue({
    holdings: [{ ...holding(), label: null }],
    instruments: [instrument()],
    version: 'unit-version',
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
it('JSON 금융 수치를 Number 변환 없이 정확한 문자열로 읽는다', () => {
  expect(parseProviderJson('{"price":12345678901234567890.123456789012}')).toEqual({
    price: '12345678901234567890.123456789012',
  });
});
it('KIS 토큰은 동시 발급을 공유하고 만료 600초 전에만 갱신한다', async () => {
  const fetch = vi.fn().mockImplementation(async () => token());
  vi.stubGlobal('fetch', fetch);
  expect(await Promise.all([getKisToken(now), getKisToken(now)])).toEqual([
    'unit-token',
    'unit-token',
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
  await getKisToken(new Date(+now + 85799000));
  expect(fetch).toHaveBeenCalledTimes(1);
  await getKisToken(new Date(+now + 85801000));
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('KIS 국내 주식 원화·전일 대비 부호와 해외 주식 달러를 매핑한다', async () => {
  const fetch = vi.fn(async (url: unknown) =>
    String(url).includes('tokenP')
      ? token()
      : fixture(String(url).includes('domestic-stock') ? 'kis-kr' : 'kis-us'),
  );
  vi.stubGlobal('fetch', fetch);
  const kr = instrument({
      assetClass: 'kr_stock',
      exchange: 'KOSPI',
      code: '005930',
      providerId: '005930',
      currency: 'KRW',
    }),
    result = await kisProvider.getQuotes([kr], signal());
  expect(result.quotes[0]).toMatchObject({
    price: '70000',
    currency: 'KRW',
    change: '-500',
    changePct: '-0.71',
    changePeriod: 'previous_close',
    asOf: null,
    delayed: null,
  });
  const us = await kisProvider.getQuotes([instrument()], signal());
  expect(us.quotes[0]).toMatchObject({
    price: '110',
    currency: 'USD',
    change: '10',
    changePct: '10',
  });
  expect(
    fetch.mock.calls.some(([url]) => new URL(String(url)).searchParams.get('EXCD') === 'NAS'),
  ).toBe(true);
});
it('CoinGecko는 심볼이 아닌 ID와 통화별 가격·24시간 변화·기준 시각을 사용한다', async () => {
  const fetch = vi.fn(async (_url: unknown) => fixture('coingecko'));
  vi.stubGlobal('fetch', fetch);
  const coin = instrument({
      assetClass: 'crypto',
      exchange: 'COINGECKO',
      code: 'BTC',
      providerId: 'bitcoin',
    }),
    kr = instrument({ ...coin, id: '00000000-0000-4000-8000-000000000011', currency: 'KRW' });
  const result = await coingeckoProvider.getQuotes([coin, kr], signal());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(new URL(String(fetch.mock.calls[0]?.[0])).searchParams.get('ids')).toBe('bitcoin');
  expect(result.quotes).toHaveLength(2);
  expect(result.quotes[0]).toMatchObject({
    price: '110.123456789012',
    change: null,
    changePct: '1.25',
    changePeriod: '24h',
    asOf: '2026-10-20T00:00:00.000Z',
  });
  expect(result.quotes[1].currency).toBe('KRW');
});
it('환율의 실제 기준 날짜를 보존한다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => fixture('frankfurter')),
  );
  expect(await getFx(signal())).toMatchObject({
    ok: true,
    value: { base: 'USD', quote: 'KRW', rate: '1400.123456789012', referenceDate: '2026-10-19' },
  });
});
it('환율의 긴 소수점도 주가의 입력 정밀도로 잘라내지 않는다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          '[{"date":"2026-10-19","base":"USD","quote":"KRW","rate":1400.123456789012345678}]',
        ),
    ),
  );
  expect(await getFx(signal())).toMatchObject({
    ok: true,
    value: { rate: '1400.123456789012345678' },
  });
});
it('형식이 틀린 토큰 응답을 네트워크 장애와 구분한다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('null')),
  );
  await expect(getKisToken(now)).rejects.toMatchObject({ code: 'malformed' });
});
it('설정 누락과 프록시 403은 다른 오류이며 비밀값과 원문 응답을 노출하지 않는다', async () => {
  const fetch = vi.fn(
    async () => new Response('proxy denied; sensitive-unit-token', { status: 403 }),
  );
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('COINGECKO_DEMO_API_KEY', '');
  const coin = instrument({
    assetClass: 'crypto',
    exchange: 'COINGECKO',
    code: 'BTC',
    providerId: 'bitcoin',
  });
  expect((await coingeckoProvider.getQuotes([coin], signal())).errors[coin.id].code).toBe(
    'missing_config',
  );
  expect(fetch).not.toHaveBeenCalled();
  const fx = await getFx(signal());
  expect(fx).toMatchObject({ ok: false, error: { code: 'network' } });
  expect(JSON.stringify(fx)).not.toContain('sensitive-unit-token');
});
it('인증 실패는 다른 종목에서도 네트워크 재시도하지 않는다', async () => {
  const fetch = vi.fn(async () => new Response('sensitive-unit-token', { status: 401 }));
  vi.stubGlobal('fetch', fetch);
  const coin = instrument({
    assetClass: 'crypto',
    exchange: 'COINGECKO',
    providerId: 'bitcoin',
    code: 'BTC',
  });
  expect((await coingeckoProvider.getQuotes([coin], signal())).errors[coin.id].code).toBe('auth');
  await coingeckoProvider.getQuotes(
    [
      instrument({
        ...coin,
        id: '00000000-0000-4000-8000-000000000011',
        providerId: 'ethereum',
        code: 'ETH',
      }),
    ],
    signal(),
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('429 Retry-After 이전에는 제공처에 다시 요청하지 않는다', async () => {
  const fetch = vi.fn(
    async () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
  );
  vi.stubGlobal('fetch', fetch);
  const first = await getFx(signal());
  expect(first).toMatchObject({
    ok: false,
    error: { code: 'rate_limit', retryAt: new Date(+now + 120000).toISOString() },
  });
  await getFx(signal());
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('잘못된 시세·환율과 지원하지 않는 거래소를 거부한다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  expect(await getFx(signal())).toMatchObject({ ok: false, error: { code: 'malformed' } });
  const unsupported = instrument({ exchange: 'UNKNOWN' });
  expect((await kisProvider.getQuotes([unsupported], signal())).errors[unsupported.id].code).toBe(
    'unsupported',
  );
});
it('8초 타임아웃으로 응답 없는 제공처 요청을 끝낸다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init.signal.addEventListener('abort', () => reject(new Error('timeout'))),
        ),
    ),
  );
  const pending = getFx(signal());
  await vi.advanceTimersByTimeAsync(8001);
  expect(await pending).toMatchObject({ ok: false, error: { code: 'network' } });
});
it('보유하지 않은 종목은 조회하지 않는다', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(
    refreshMarket(
      { userId: 'unit' } as SessionContext,
      ['00000000-0000-4000-8000-000000000099'],
      now,
    ),
  ).rejects.toMatchObject({ status: 403 });
  expect(fetch).not.toHaveBeenCalled();
});
it('동시 새로고침은 같은 종목과 환율의 외부 요청을 공유한다', async () => {
  const fetch = vi.fn(async (url: unknown) =>
    String(url).includes('tokenP')
      ? token()
      : fixture(String(url).includes('frankfurter') ? 'frankfurter' : 'kis-us'),
  );
  vi.stubGlobal('fetch', fetch);
  const ctx = { userId: 'unit' } as SessionContext;
  const results = await Promise.all([
    refreshMarket(ctx, [instrument().id], now),
    refreshMarket(ctx, [instrument().id], now),
  ]);
  expect(results.every((r) => r.quotes.length === 1 && r.fx !== null)).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(3);
});
it('R5: 만료된 가격을 보존할 때 이전 성공 시각과 stale 상태를 전달한다', async () => {
  const fetch = vi.fn(async (url: unknown) =>
    String(url).includes('tokenP')
      ? token()
      : fixture(String(url).includes('frankfurter') ? 'frankfurter' : 'kis-us'),
  );
  vi.stubGlobal('fetch', fetch);
  const ctx = { userId: 'unit' } as SessionContext;
  const first = await refreshMarket(ctx, [instrument().id], now);
  vi.setSystemTime(new Date(+now + 61000));
  fetch.mockImplementation(async () => new Response('', { status: 403 }));
  const stale = await refreshMarket(ctx, [instrument().id], new Date(+now + 61000));
  expect(stale.quotes[0]).toMatchObject({ stale: true, fetchedAt: first.quotes[0].fetchedAt });
  expect(stale.errors[instrument().id].code).toBe('network');
});
