import { z } from 'zod';
import { idSchema } from '@/modules/ledger/schema';
export const quantitySchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,19})(\.\d{1,18})?$/, '수량은 0 이상, 소수점 18자리까지 입력해 주세요.');
export const priceSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,25})(\.\d{1,12})?$/, '매수가는 0 이상, 소수점 12자리까지 입력해 주세요.');
export const investmentAccountSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(1000),
  kind: z.enum(['brokerage', 'exchange']),
  archived: z.boolean().default(false),
});
export const holdingSchema = z.object({
  id: idSchema.optional(),
  accountId: idSchema,
  instrumentId: idSchema,
  quantity: quantitySchema,
  averageCost: priceSchema,
  label: z.string().trim().max(120).nullable().default(null),
});
export const instrumentInput = z
  .object({
    assetClass: z.enum(['kr_stock', 'us_stock', 'crypto']),
    exchange: z.string().trim().toUpperCase().min(1).max(20),
    code: z.string().trim().toUpperCase().min(1).max(30),
    providerId: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(120),
    currency: z.enum(['KRW', 'USD']),
    newsAliases: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  })
  .superRefine((v, c) => {
    if (
      v.assetClass === 'kr_stock' &&
      (!['KOSPI', 'KOSDAQ'].includes(v.exchange) ||
        !/^\d{6}$/.test(v.code) ||
        v.providerId !== v.code ||
        v.currency !== 'KRW')
    )
      c.addIssue({
        code: 'custom',
        message: '국내 주식의 거래소·6자리 종목 코드·원화 통화를 확인해 주세요.',
      });
    if (
      v.assetClass === 'us_stock' &&
      (!['NASDAQ', 'NYSE', 'AMEX'].includes(v.exchange) ||
        !/^[A-Z0-9][A-Z0-9./-]{0,19}$/.test(v.code) ||
        !/^[A-Z0-9][A-Z0-9./-]{0,19}$/i.test(v.providerId) ||
        v.currency !== 'USD')
    )
      c.addIssue({
        code: 'custom',
        message: '미국 주식의 거래소·종목 코드·달러 통화를 확인해 주세요.',
      });
    if (
      v.assetClass === 'crypto' &&
      (v.exchange !== 'COINGECKO' || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(v.providerId))
    )
      c.addIssue({ code: 'custom', message: '코인은 CoinGecko ID로 등록해 주세요. 예: bitcoin' });
  });
export const accountRecord = investmentAccountSchema.extend({
  id: idSchema,
  version: z.number().int().positive(),
});
export const holdingRecord = holdingSchema.extend({
  id: idSchema,
  version: z.number().int().positive(),
});
export const instrumentRecord = instrumentInput.and(z.object({ id: idSchema }));
