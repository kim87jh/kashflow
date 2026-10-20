import type { LocalDate } from '@/modules/ledger/types';
export type Quote = {
  instrumentId: string;
  price: string;
  currency: 'KRW' | 'USD';
  change: string | null;
  changePct: string | null;
  changePeriod: 'previous_close' | '24h' | null;
  provider: string;
  asOf: string | null;
  fetchedAt: string;
  stale?: boolean;
  delayed: boolean | null;
};
export type Fx = {
  base: 'USD';
  quote: 'KRW';
  rate: string;
  referenceDate: LocalDate;
  provider: string;
  fetchedAt: string;
  stale?: boolean;
};
import type { Instrument } from '@/modules/investments/types';
export type ProviderError = {
  code: 'missing_config' | 'auth' | 'rate_limit' | 'network' | 'unsupported' | 'malformed';
  message: string;
  retryAt: string | null;
};
export type Result<T> = { ok: true; value: T } | { ok: false; error: ProviderError };
export type MarketProvider = {
  getQuotes: (
    instruments: Instrument[],
    signal: AbortSignal,
  ) => Promise<{ quotes: Quote[]; errors: Record<string, ProviderError> }>;
};
export type MarketRefresh = {
  quotes: Quote[];
  fx: Fx | null;
  errors: Record<string, ProviderError>;
  nextAllowedAt: string | null;
  fetchedAt: string;
};
