import { it, expect } from 'vitest';
import fixture from '../fixtures/providers/marketaux.json';
import { instrument } from '../support/investment-fixtures';
import { normalizeArticles } from '@/modules/news/normalize';
const asset = instrument({ name: 'Apple Inc.', newsAliases: ['Apple'] });
const article = fixture.data[0];
it('거래소와 심볼이 일치하는 기사에 출처·UTC 시각·연관 근거를 부여한다', () => {
  expect(normalizeArticles(fixture, asset)[0]).toMatchObject({
    instrumentId: asset.id,
    relevance: 'entity',
    publisher: 'Example Publisher',
    publishedAt: '2026-10-20T00:00:00.000Z',
    url: 'https://publisher.example/apple',
  });
});
it('다른 거래소의 같은 심볼과 동명 코인을 직접 관련 기사로 만들지 않는다', () => {
  expect(
    normalizeArticles(
      {
        data: [
          {
            ...article,
            entities: [
              { symbol: 'AAPL', exchange: 'NYSE', name: 'Different Company', type: 'equity' },
            ],
          },
        ],
      },
      asset,
    ),
  ).toEqual([]);
  const coin = instrument({
    assetClass: 'crypto',
    code: 'ONE',
    providerId: 'harmony',
    name: 'Harmony',
    newsAliases: [],
  });
  expect(
    normalizeArticles(
      {
        data: [
          {
            ...article,
            title: 'Other One coin news',
            description: 'Other coin',
            entities: [{ symbol: 'ONE', type: 'cryptocurrency', name: 'Other One' }],
          },
        ],
      },
      coin,
    ),
  ).toEqual([]);
});
it('이름 검색은 검색 결과로만 표시하고 URL 중복을 제거하며 최신 3개만 남긴다', () => {
  const data = Array.from({ length: 5 }, (_, n) => ({
    ...article,
    title: 'Apple story',
    entities: [],
    url: `https://publisher.example/${n}`,
    published_at: `2026-10-${20 - n}T00:00:00Z`,
  }));
  data.push({ ...data[0], url: data[0].url + '#section' });
  const rows = normalizeArticles({ data }, asset);
  expect(rows).toHaveLength(3);
  expect(rows[0].relevance).toBe('keyword');
  expect(new Set(rows.map((x) => x.url)).size).toBe(3);
});
it('위험 URL·누락 출처·시간대 없는 시각·빈 제목·사용자정보 URL을 제외한다', () => {
  const invalid = [
    { url: 'javascript:alert(1)' },
    { source: '' },
    { published_at: '2026-10-20T09:00:00' },
    { title: '' },
    { url: 'https://user:pass@example.com/a' },
  ];
  expect(normalizeArticles({ data: invalid.map((x) => ({ ...article, ...x })) }, asset)).toEqual(
    [],
  );
  expect(normalizeArticles(null, asset)).toEqual([]);
});
