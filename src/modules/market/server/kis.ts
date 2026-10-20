import 'server-only';
import type { Instrument } from '@/modules/investments/types';
import type { MarketProvider, Quote, ProviderError } from '../types';
import { safeProviderError, providerError } from '../errors';
import { kisConfig } from './config';
import { getKisToken } from './kis-token';
import { blockProvider, fetchProviderJson } from './transport';
import { decimal, objectRecord, signedChange } from './normalize';
const exchanges: Record<string, string> = { NASDAQ: 'NAS', NYSE: 'NYS', AMEX: 'AMS' };
async function getQuote(instrument: Instrument, signal: AbortSignal): Promise<Quote> {
  if (
    instrument.assetClass === 'crypto' ||
    (instrument.assetClass === 'us_stock' && !exchanges[instrument.exchange])
  )
    throw providerError('unsupported');
  const config = kisConfig(),
    token = await getKisToken(new Date()),
    domestic = instrument.assetClass === 'kr_stock';
  const url = new URL(
    domestic
      ? '/uapi/domestic-stock/v1/quotations/inquire-price'
      : '/uapi/overseas-price/v1/quotations/price',
    'https://openapi.koreainvestment.com:9443',
  );
  if (domestic) {
    url.searchParams.set('FID_COND_MRKT_DIV_CODE', 'J');
    url.searchParams.set('FID_INPUT_ISCD', instrument.providerId);
  } else {
    url.searchParams.set('AUTH', '');
    url.searchParams.set('EXCD', exchanges[instrument.exchange]);
    url.searchParams.set('SYMB', instrument.providerId);
  }
  const raw = objectRecord(
    await fetchProviderJson(
      'kis',
      url,
      {
        headers: {
          authorization: `Bearer ${token}`,
          appkey: config.key,
          appsecret: config.secret,
          tr_id: domestic ? 'FHKST01010100' : 'HHDFS00000300',
          custtype: 'P',
          'content-type': 'application/json; charset=utf-8',
        },
      },
      signal,
    ),
  );
  if (raw.rt_cd !== '0') {
    const code = typeof raw.msg_cd === 'string' ? raw.msg_cd : '';
    const error =
      code === 'EGW00201'
        ? providerError('rate_limit', undefined, new Date(Date.now() + 60000).toISOString())
        : ['EGW00121', 'EGW00123', 'EGW00101', 'EGW00103'].includes(code)
          ? providerError('auth')
          : providerError('malformed');
    blockProvider('kis', error);
    throw error;
  }
  if (!raw.output || typeof raw.output !== 'object' || Array.isArray(raw.output))
    throw providerError('malformed');
  const output = raw.output as Record<string, unknown>;
  const change = signedChange(
      domestic ? output.prdy_vrss : output.diff,
      domestic ? output.prdy_vrss_sign : output.sign,
    ),
    changePct = signedChange(
      domestic ? output.prdy_ctrt : output.rate,
      domestic ? output.prdy_vrss_sign : output.sign,
    );
  return {
    instrumentId: instrument.id,
    price: decimal(domestic ? output.stck_prpr : output.last, { positive: true }),
    currency: domestic ? 'KRW' : 'USD',
    change,
    changePct,
    changePeriod: change !== null || changePct !== null ? 'previous_close' : null,
    provider: '한국투자증권',
    asOf: null,
    fetchedAt: new Date().toISOString(),
    delayed: null,
  };
}
export const kisProvider: MarketProvider = {
  async getQuotes(instruments, signal) {
    const quotes: Quote[] = [],
      errors: Record<string, ProviderError> = {};
    await Promise.all(
      instruments.map(async (i) => {
        try {
          quotes.push(await getQuote(i, signal));
        } catch (error) {
          errors[i.id] = safeProviderError(error);
        }
      }),
    );
    return { quotes, errors };
  },
};
