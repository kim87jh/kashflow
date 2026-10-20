import 'server-only';
import type { SessionContext } from '@/lib/auth';
import { DomainError } from '@/lib/errors';
import { getHoldings } from '@/modules/investments/server/holdings';
import { getOrLoad } from '@/modules/market/cache';
import { providerError } from '@/modules/market/errors';
import { fetchProviderJson, blockProvider } from '@/modules/market/server/transport';
import { normalizeArticles } from '../normalize';
import type { Article } from '../types';
export async function getNews(ctx: SessionContext, instrumentId: string, now: Date) {
  const owned = await getHoldings(ctx),
    instrument = owned.instruments.find((i) => i.id === instrumentId);
  if (!instrument)
    throw new DomainError('FORBIDDEN', '등록된 보유 종목만 조회할 수 있습니다.', 403);
  const result = await getOrLoad<{ articles: Article[]; fetchedAt: string }>(
    'news:' + instrument.id,
    1800000,
    async () => {
      const key = process.env.MARKETAUX_API_TOKEN;
      if (!key?.trim()) throw providerError('missing_config', '뉴스 연결 설정이 필요합니다.');
      const url = new URL('https://api.marketaux.com/v1/news/all');
      url.searchParams.set('api_token', key);
      url.searchParams.set(
        'search',
        [instrument.name, instrument.code, instrument.exchange, ...instrument.newsAliases]
          .filter(Boolean)
          .map((v) => '"' + v.replace(/["\\]/g, '') + '"')
          .join(' | '),
      );
      url.searchParams.set('sort', 'published_desc');
      url.searchParams.set('limit', '3');
      url.searchParams.set('filter_entities', 'false');
      const raw = await fetchProviderJson('marketaux', url);
      if (!raw || typeof raw !== 'object' || !('data' in raw) || !Array.isArray(raw.data)) {
        const code =
          raw && typeof raw === 'object' && 'error' in raw ? JSON.stringify(raw.error) : '';
        const error = code.includes('usage_limit')
          ? providerError('rate_limit', undefined, new Date(+now + 1800000).toISOString())
          : code.includes('invalid_api_token')
            ? providerError('auth')
            : providerError('malformed');
        blockProvider('marketaux', error);
        throw error;
      }
      return { articles: normalizeArticles(raw, instrument), fetchedAt: now.toISOString() };
    },
    now,
  );
  return {
    articles: result.value?.articles ?? [],
    error: result.error,
    fetchedAt: result.value?.fetchedAt ?? null,
  };
}
