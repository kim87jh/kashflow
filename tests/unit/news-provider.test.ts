import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import fixture from '../fixtures/providers/marketaux.json';
import { getNews } from '@/modules/news/server/marketaux';
import { getHoldings } from '@/modules/investments/server/holdings';
import { instrument, holding } from '../support/investment-fixtures';
import { clearMarketCache } from '@/modules/market/cache';
import { resetProviderTransport } from '@/modules/market/server/transport';
import type { SessionContext } from '@/lib/auth';
vi.mock('@/modules/investments/server/holdings', () => ({ getHoldings: vi.fn() }));
const ctx = {} as SessionContext,
  now = new Date('2026-10-20T00:00:00Z'),
  asset = instrument({ name: 'Apple Inc.', newsAliases: ['Apple'] });
beforeEach(() => {
  clearMarketCache();
  resetProviderTransport();
  vi.stubEnv('MARKETAUX_API_TOKEN', 'private-news-unit-token');
  vi.mocked(getHoldings).mockResolvedValue({
    holdings: [{ ...holding(), label: null }],
    instruments: [asset],
    version: 'test',
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it('보유 종목만 조회하고 30분간 요청을 공유한다', async () => {
  const fetch = vi.fn(async () => Response.json(fixture));
  vi.stubGlobal('fetch', fetch);
  await expect(getNews(ctx, 'not-owned', now)).rejects.toMatchObject({ status: 403 });
  expect(fetch).not.toHaveBeenCalled();
  const [a, b] = await Promise.all([getNews(ctx, asset.id, now), getNews(ctx, asset.id, now)]);
  expect(a.articles).toHaveLength(1);
  expect(b).toEqual(a);
  await getNews(ctx, asset.id, new Date(+now + 1799000));
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('설정·쿼터·응답 오류는 안전하게 구분하고 토큰을 노출하지 않는다', async () => {
  const fetch = vi.fn(
    async () =>
      new Response('api_token=private-news-unit-token', {
        status: 429,
        headers: { 'retry-after': '60' },
      }),
  );
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('MARKETAUX_API_TOKEN', '');
  expect(await getNews(ctx, asset.id, now)).toMatchObject({
    articles: [],
    error: { code: 'missing_config' },
  });
  expect(fetch).not.toHaveBeenCalled();
  clearMarketCache();
  vi.stubEnv('MARKETAUX_API_TOKEN', 'private-news-unit-token');
  const r = await getNews(ctx, asset.id, now);
  expect(r.error?.code).toBe('rate_limit');
  expect(JSON.stringify(r)).not.toContain('private-news-unit-token');
});
it('잘못된 성공 응답은 기사가 없는 정상 응답과 구분한다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ unexpected: true })),
  );
  expect((await getNews(ctx, asset.id, now)).error?.code).toBe('malformed');
});
