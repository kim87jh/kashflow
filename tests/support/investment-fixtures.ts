import type { Instrument, Holding } from '@/modules/investments/types';
import type { Quote, Fx } from '@/modules/market/types';
export const INVESTMENT_ACCOUNT_ID = '00000000-0000-4000-8000-000000000008',
  INSTRUMENT_ID = '00000000-0000-4000-8000-000000000009';
export const investmentAccount = {
  id: INVESTMENT_ACCOUNT_ID,
  name: '나의 증권 계좌',
  kind: 'brokerage' as const,
  archived: false,
  version: 1,
};
export function instrument(overrides: Partial<Instrument> = {}): Instrument {
  return {
    id: INSTRUMENT_ID,
    assetClass: 'us_stock',
    exchange: 'NASDAQ',
    code: 'AAPL',
    providerId: 'AAPL',
    name: 'Apple',
    currency: 'USD',
    newsAliases: ['Apple Inc.'],
    ...overrides,
  };
}
export function holding(overrides: Partial<Holding> = {}): Holding {
  return {
    id: '00000000-0000-4000-8000-000000000010',
    accountId: INVESTMENT_ACCOUNT_ID,
    instrumentId: INSTRUMENT_ID,
    quantity: '2',
    averageCost: '100',
    version: 1,
    ...overrides,
  };
}
export function quote(overrides: Partial<Quote> = {}): Quote {
  return {
    instrumentId: INSTRUMENT_ID,
    price: '110',
    currency: 'USD',
    change: '1',
    changePct: '0.917431',
    changePeriod: 'previous_close',
    provider: 'test provider',
    asOf: '2026-10-20T00:00:00Z',
    fetchedAt: '2026-10-20T00:00:00Z',
    delayed: null,
    ...overrides,
  };
}
export const fx: Fx = {
  base: 'USD',
  quote: 'KRW',
  rate: '1400',
  referenceDate: '2026-10-20',
  provider: 'fixture',
  fetchedAt: '2026-10-20T00:00:00Z',
};
