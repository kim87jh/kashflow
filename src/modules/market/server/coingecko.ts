import 'server-only';
import type { MarketProvider, Quote, ProviderError } from '../types';
import { providerError, safeProviderError } from '../errors';
import { coingeckoConfig } from './config';
import { fetchProviderJson } from './transport';
import { decimal, optionalDecimal } from './normalize';
export const coingeckoProvider: MarketProvider = {
  async getQuotes(instruments, signal) {
    const quotes: Quote[] = [],
      errors: Record<string, ProviderError> = {};
    if (!instruments.length) return { quotes, errors };
    try {
      const { key } = coingeckoConfig();
      for (let start = 0; start < instruments.length; start += 100) {
        const batch = instruments.slice(start, start + 100);
        const url = new URL('https://api.coingecko.com/api/v3/simple/price');
        url.searchParams.set('ids', Array.from(new Set(batch.map((i) => i.providerId))).join(','));
        url.searchParams.set(
          'vs_currencies',
          Array.from(new Set(batch.map((i) => i.currency.toLowerCase()))).join(','),
        );
        url.searchParams.set('include_24hr_change', 'true');
        url.searchParams.set('include_last_updated_at', 'true');
        url.searchParams.set('precision', 'full');
        const raw = (await fetchProviderJson(
          'coingecko',
          url,
          { headers: { 'x-cg-demo-api-key': key } },
          signal,
        )) as Record<string, unknown>;
        for (const instrument of batch) {
          try {
            if (instrument.assetClass !== 'crypto') throw providerError('unsupported');
            const row = raw[instrument.providerId];
            if (!row || typeof row !== 'object')
              throw providerError(
                'unsupported',
                'CoinGecko에서 해당 코인의 시세를 찾지 못했습니다. ID를 확인해 주세요.',
              );
            const values = row as Record<string, unknown>,
              currency = instrument.currency.toLowerCase();
            const stamp =
              typeof values.last_updated_at === 'string' && /^\d+$/.test(values.last_updated_at)
                ? Number(values.last_updated_at)
                : null;
            const time =
              stamp !== null && Number.isSafeInteger(stamp) && stamp > 0 && stamp < 1e11
                ? new Date(stamp * 1000).toISOString()
                : null;
            const pct = optionalDecimal(values[currency + '_24h_change']);
            quotes.push({
              instrumentId: instrument.id,
              price: decimal(values[currency], { positive: true }),
              currency: instrument.currency,
              change: null,
              changePct: pct,
              changePeriod: pct !== null ? '24h' : null,
              provider: 'CoinGecko',
              asOf: time,
              fetchedAt: new Date().toISOString(),
              delayed: null,
            });
          } catch (error) {
            errors[instrument.id] = safeProviderError(error, 'malformed');
          }
        }
      }
    } catch (error) {
      for (const instrument of instruments)
        if (!quotes.some((q) => q.instrumentId === instrument.id))
          errors[instrument.id] = safeProviderError(error);
    }
    return { quotes, errors };
  },
};
