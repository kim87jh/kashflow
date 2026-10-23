// Foreign-currency amounts. Records keep KRW as the amount that leaves the account;
// the original currency, amount and the reference rate used are kept for display.
import { z } from 'zod';
import { Decimal } from '@/modules/ledger/money';
import { validDate } from '@/modules/ledger/dates';

const dateSchema = z.string().refine(validDate, '올바른 날짜를 입력해 주세요.');

export const FOREIGN_CURRENCIES = ['USD', 'JPY', 'EUR'] as const;
export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number];
export type Currency = 'KRW' | ForeignCurrency;
export const currencyLabels: Record<Currency, string> = {
  KRW: '원 (KRW)',
  USD: '달러 (USD)',
  JPY: '엔 (JPY)',
  EUR: '유로 (EUR)',
};
const symbols: Record<ForeignCurrency, string> = { USD: '$', JPY: '¥', EUR: '€' };
/**
 * Card networks plus the issuer typically add about 1.1–1.6% on overseas purchases
 * (brand fee ~1.0–1.4% + issuer service fee ~0.2–0.3%). Used only for estimates.
 */
export const DEFAULT_FX_FEE_PCT = '1.4';

export const foreignAmountSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/, '외화 금액은 소수 둘째 자리까지 입력해 주세요.')
  .refine((v) => Number(v) > 0, '0보다 큰 금액을 입력해 주세요.');
export const fxRateSchema = z.string().regex(/^\d{1,8}(\.\d{1,8})?$/);
/** Optional currency fields shared by transactions and schedule revisions. */
export const fxFields = {
  currency: z.enum(FOREIGN_CURRENCIES).nullable().default(null),
  foreignAmount: foreignAmountSchema.nullable().default(null),
  fxRate: fxRateSchema.nullable().default(null),
  fxRateOn: dateSchema.nullable().default(null),
};
export type FxFields = {
  currency?: ForeignCurrency | null;
  foreignAmount?: string | null;
  fxRate?: string | null;
  fxRateOn?: string | null;
};
export const noFx: Required<FxFields> = {
  currency: null,
  foreignAmount: null,
  fxRate: null,
  fxRateOn: null,
};
export function checkFxPair(v: FxFields, c: z.RefinementCtx) {
  if (!!v.currency !== !!v.foreignAmount)
    c.addIssue({ code: 'custom', message: '외화 금액과 통화를 함께 입력해 주세요.' });
  if (!v.currency && (v.fxRate || v.fxRateOn))
    c.addIssue({ code: 'custom', message: '환율은 외화 금액에만 지정할 수 있어요.' });
}

/** 원화 예상 = 외화 금액 × 기준환율 × (1 + 수수료율 ÷ 100), rounded to whole won. */
export function estimateKrw(foreignAmount: string, rate: string, feePct: string = '0'): string {
  return new Decimal(foreignAmount)
    .mul(rate)
    .mul(new Decimal(1).plus(new Decimal(feePct || '0').div(100)))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toFixed(0);
}
export function formatForeign(currency: ForeignCurrency, amount: string): string {
  const value = new Decimal(amount);
  const digits = currency === 'JPY' && value.isInteger() ? 0 : 2;
  const [int, frac] = value.toFixed(digits).split('.');
  return `${symbols[currency]}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? '.' + frac : ''}`;
}
export function formatRate(currency: ForeignCurrency, rate: string): string {
  return `1 ${currency} = ${new Decimal(rate).toDecimalPlaces(2).toFixed(2)}원`;
}
