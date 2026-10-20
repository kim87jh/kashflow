import type { Money } from '@/modules/ledger/types';
export type InvestmentAccount = {
  id: string;
  name: string;
  kind: 'brokerage' | 'exchange';
  archived: boolean;
  version: number;
};
export type Instrument = {
  id: string;
  assetClass: 'kr_stock' | 'us_stock' | 'crypto';
  exchange: string;
  code: string;
  providerId: string;
  name: string;
  currency: 'KRW' | 'USD';
  newsAliases: string[];
};
export type Holding = {
  id: string;
  accountId: string;
  instrumentId: string;
  quantity: string;
  averageCost: string;
  version: number;
  label?: string | null;
};
export type PositionValuation = {
  holdingId: string;
  valueLocal: string | null;
  pnlLocal: string | null;
  valueKrw: Money | null;
  pnlKrw: Money | null;
};
export type PortfolioValuation = {
  complete: boolean;
  totalKrw: Money | null;
  partialKrw: Money;
  missing: string[];
  rows: PositionValuation[];
};
