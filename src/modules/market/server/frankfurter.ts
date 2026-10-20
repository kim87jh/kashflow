import 'server-only';
import { validDate } from '@/modules/ledger/dates';
import type { Fx, Result } from '../types';
import { providerError, safeProviderError } from '../errors';
import { fetchProviderJson } from './transport';
import { decimal } from './normalize';
export async function getFx(signal: AbortSignal): Promise<Result<Fx>> {
  try {
    const raw = await fetchProviderJson(
      'frankfurter',
      'https://api.frankfurter.dev/v2/rates?base=USD&quotes=KRW',
      {},
      signal,
    );
    if (!Array.isArray(raw)) throw providerError('malformed');
    const row = raw.find(
      (r) => r && typeof r === 'object' && r.base === 'USD' && r.quote === 'KRW',
    );
    if (!row || typeof row.date !== 'string' || !validDate(row.date))
      throw providerError('malformed');
    return {
      ok: true,
      value: {
        base: 'USD',
        quote: 'KRW',
        rate: decimal(row.rate, { positive: true, maxPlaces: 30 }),
        referenceDate: row.date,
        provider: 'Frankfurter · 공식 기관 혼합 기준환율',
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    return { ok: false, error: safeProviderError(error) };
  }
}
