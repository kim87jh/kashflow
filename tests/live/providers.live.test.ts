import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { kisProvider } from '@/modules/market/server/kis';
import { coingeckoProvider } from '@/modules/market/server/coingecko';
import { getFx } from '@/modules/market/server/frankfurter';
import { getNews } from '@/modules/news/server/marketaux';
import type { Instrument } from '@/modules/investments/types';
import type { SessionContext } from '@/lib/auth';
import { withLocalUsers } from '../support/local-users';
const assets: Instrument[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    assetClass: 'kr_stock',
    exchange: 'KOSPI',
    code: '005930',
    providerId: '005930',
    name: 'Samsung Electronics',
    currency: 'KRW',
    newsAliases: ['삼성전자'],
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    assetClass: 'us_stock',
    exchange: 'NASDAQ',
    code: 'AAPL',
    providerId: 'AAPL',
    name: 'Apple Inc.',
    currency: 'USD',
    newsAliases: ['Apple'],
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    assetClass: 'crypto',
    exchange: 'COINGECKO',
    code: 'BTC',
    providerId: 'bitcoin',
    name: 'Bitcoin',
    currency: 'USD',
    newsAliases: ['비트코인'],
  },
];
it.each(assets)('LIVE $assetClass 시세·통화·조회 시각', async (asset) => {
  const provider = asset.assetClass === 'crypto' ? coingeckoProvider : kisProvider,
    result = await provider.getQuotes([asset], new AbortController().signal);
  expect(result.errors).toEqual({});
  expect(result.quotes).toHaveLength(1);
  const q = result.quotes[0];
  expect(q.currency).toBe(asset.currency);
  expect(Number(q.price)).toBeGreaterThan(0);
  expect(Number.isFinite(Date.parse(q.fetchedAt))).toBe(true);
  if (asset.assetClass === 'crypto') expect(q.asOf).not.toBeNull();
});
it('LIVE USD/KRW 기준환율과 실제 기준 날짜', async () => {
  const fx = await getFx(new AbortController().signal);
  expect(fx.ok).toBe(true);
  if (!fx.ok) throw new Error('LIVE 환율 연결 실패: ' + fx.error.code);
  expect(Number(fx.value.rate)).toBeGreaterThan(0);
  expect(fx.value.referenceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
it.each(assets)('LIVE $assetClass 뉴스 관련성·출처·시각·안전 원문', async (asset) =>
  withLocalUsers(async ({ a }) => {
    const account = await a.client.rpc('save_investment_account', {
        p_input: { name: 'LIVE 검증 전용', kind: 'brokerage', archived: false },
        p_key: randomUUID(),
      }),
      registered = await a.client.rpc('register_instrument', { p_input: asset });
    expect(registered.error).toBeNull();
    const saved = await a.client.rpc('save_holding', {
      p_input: {
        accountId: account.data.id,
        instrumentId: registered.data.id,
        quantity: '1',
        averageCost: '0',
      },
      p_key: randomUUID(),
    });
    expect(saved.error).toBeNull();
    const news = await getNews(
      { userId: a.id, timezone: 'Asia/Seoul', supabase: a.client } as SessionContext,
      registered.data.id,
      new Date(),
    );
    expect(news.error).toBeNull();
    expect(news.articles.length, '관련성 확인 대기: 실제 기사가 없습니다.').toBeGreaterThan(0);
    expect(
      news.articles.every(
        (article) =>
          article.publisher &&
          Number.isFinite(Date.parse(article.publishedAt)) &&
          /^https?:/.test(article.url) &&
          ['entity', 'keyword'].includes(article.relevance),
      ),
    ).toBe(true);
  }),
);
