import 'server-only';
import { getOrLoad } from '@/modules/market/cache';
import { fetchProviderJson } from '@/modules/market/server/transport';
import { decimal } from '@/modules/market/server/normalize';
import { providerError } from '@/modules/market/errors';
import { validDate } from '@/modules/ledger/dates';
import type { ForeignCurrency } from '../currency';

export type KrwRate = { currency: ForeignCurrency; rate: string; rateOn: string; provider: string };
/**
 * KRW per one unit of the currency on `date` (the latest published rate on or before it).
 * Dates after today use the latest rate. Past dates never change, so they are cached longer.
 */
export async function getKrwRate(
  currency: ForeignCurrency,
  date: string | null,
  today: string,
): Promise<KrwRate> {
  const day = date && date < today ? date : null;
  const cached = await getOrLoad<KrwRate>(
    `fx:${currency}:${day ?? 'latest'}`,
    day ? 7 * 24 * 3600_000 : 3600_000,
    async () => {
      const query = new URLSearchParams({ base: currency, quotes: 'KRW' });
      if (day) query.set('date', day);
      const raw = await fetchProviderJson(
        'frankfurter',
        `https://api.frankfurter.dev/v2/rates?${query}`,
        {},
        AbortSignal.timeout(8000),
      );
      const rows = Array.isArray(raw) ? raw : [];
      const row = rows.find(
        (r) => r && typeof r === 'object' && r.base === currency && r.quote === 'KRW',
      );
      if (!row || typeof row.date !== 'string' || !validDate(row.date))
        throw providerError('malformed');
      return {
        currency,
        rate: decimal(row.rate, { positive: true, maxPlaces: 30 }),
        rateOn: row.date,
        provider: 'Frankfurter 기준환율',
      };
    },
    new Date(),
  );
  if (!cached.value) throw cached.error ?? providerError('network');
  return cached.value;
}
