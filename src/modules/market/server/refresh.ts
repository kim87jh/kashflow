import 'server-only';
import type { SessionContext } from '@/lib/auth';
import { DomainError } from '@/lib/errors';
import { Decimal } from '@/modules/ledger/money';
import { getHoldings } from '@/modules/investments/server/holdings';
import type { Instrument } from '@/modules/investments/types';
import type { Quote, Fx, ProviderError, MarketRefresh } from '../types';
import { getOrLoad } from '../cache';
import { providerError } from '../errors';
import { kisProvider } from './kis';
import { coingeckoProvider } from './coingecko';
import { getFx } from './frankfurter';
type Job = {
  instrument: Instrument;
  resolve: (q: Quote) => void;
  reject: (e: ProviderError) => void;
};
let jobs: Job[] = [],
  scheduled = false;
function loadQuote(instrument: Instrument): Promise<Quote> {
  return new Promise((resolve, reject) => {
    jobs.push({ instrument, resolve, reject });
    if (!scheduled) {
      scheduled = true;
      void Promise.resolve().then(flush);
    }
  });
}
async function flush() {
  const batch = jobs;
  jobs = [];
  scheduled = false;
  await Promise.all(
    [true, false].map(async (crypto) => {
      const group = batch.filter((j) => (j.instrument.assetClass === 'crypto') === crypto);
      if (!group.length) return;
      try {
        const provider = crypto ? coingeckoProvider : kisProvider;
        const result = await provider.getQuotes(
          group.map((j) => j.instrument),
          new AbortController().signal,
        );
        for (const job of group) {
          const quote = result.quotes.find((q) => q.instrumentId === job.instrument.id);
          if (quote) job.resolve(quote);
          else job.reject(result.errors[job.instrument.id] ?? providerError('malformed'));
        }
      } catch {
        for (const job of group) job.reject(providerError('network'));
      }
    }),
  );
}
export async function refreshMarket(
  ctx: SessionContext,
  instrumentIds: string[],
  now: Date,
): Promise<MarketRefresh> {
  const owned = await getHoldings(ctx),
    requested = Array.from(new Set(instrumentIds)),
    ownedIds = new Set(owned.holdings.map((h) => h.instrumentId));
  if (requested.some((id) => !ownedIds.has(id)))
    throw new DomainError('FORBIDDEN', '등록된 보유 종목만 조회할 수 있습니다.', 403);
  const positive = new Set(
      owned.holdings.filter((h) => new Decimal(h.quantity).gt(0)).map((h) => h.instrumentId),
    ),
    assets = owned.instruments.filter((i) => requested.includes(i.id) && positive.has(i.id));
  const quotes: Quote[] = [],
    errors: Record<string, ProviderError> = {};
  await Promise.all(
    assets.map(async (instrument) => {
      const result = await getOrLoad(
        'quote:' + instrument.id,
        60000,
        () => loadQuote(instrument),
        now,
      );
      if (result.value) quotes.push({ ...result.value, stale: result.stale });
      if (result.error) errors[instrument.id] = result.error;
    }),
  );
  let fx: Fx | null = null;
  if (quotes.some((q) => q.currency === 'USD')) {
    const result = await getOrLoad(
      'fx:USD:KRW',
      43200000,
      async () => {
        const fx = await getFx(new AbortController().signal);
        if (!fx.ok) throw fx.error;
        return fx.value;
      },
      now,
    );
    fx = result.value ? { ...result.value, stale: result.stale } : null;
    if (result.error) errors.fx = result.error;
  }
  const times = Object.values(errors)
    .flatMap((e) => (e.retryAt ? [Date.parse(e.retryAt)] : []))
    .filter(Number.isFinite);
  return {
    quotes,
    fx,
    errors,
    nextAllowedAt: times.length
      ? new Date(Math.max(...times)).toISOString()
      : quotes.length
        ? new Date(now.getTime() + 60000).toISOString()
        : null,
    fetchedAt: now.toISOString(),
  };
}
