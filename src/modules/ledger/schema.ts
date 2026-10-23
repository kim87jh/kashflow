import { z } from 'zod';
import { validDate } from './dates';
import { checkFxPair, fxFields } from '@/modules/fx/currency';
export const idSchema = z.uuid();
export const moneySchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, '금액은 원 단위 정수로 입력해 주세요.')
  .refine(
    (v) => /^\d+$/.test(v) && BigInt(v) <= 9223372036854775807n,
    '금액이 허용 범위를 초과했습니다.',
  );
export const positiveMoney = moneySchema.refine(
  (v) => /^\d+$/.test(v) && BigInt(v) > 0n,
  '0원보다 큰 금액을 입력해 주세요.',
);
export const dateSchema = z.string().refine(validDate, '올바른 날짜를 입력해 주세요.');
export const occurrenceSchema = z.object({
  source: z.enum(['schedule', 'debt']),
  sourceId: idSchema,
  scheduledOn: dateSchema,
});
export const transactionSchema = z
  .object({
    id: idSchema.optional(),
    kind: z.enum([
      'income',
      'expense',
      'refund',
      'transfer',
      'debt_payment',
      'investment_in',
      'investment_out',
    ]),
    amount: positiveMoney,
    occurredOn: dateSchema,
    accountId: idSchema,
    toAccountId: idSchema.nullable().default(null),
    categoryId: idSchema.nullable().default(null),
    memo: z.string().max(1000).nullable().default(null),
    refundOfId: idSchema.nullable().default(null),
    refundReason: z.string().max(500).nullable().default(null),
    occurrence: occurrenceSchema.nullable().default(null),
    paymentMethodId: idSchema.nullable().default(null),
    ...fxFields,
  })
  .superRefine((v, c) => {
    checkFxPair(v, c);
    if (v.currency && !['expense', 'refund', 'income'].includes(v.kind))
      c.addIssue({ code: 'custom', message: '외화 금액은 지출·환불·수입에만 쓸 수 있어요.' });
    if (v.kind === 'transfer' && (!v.toAccountId || v.toAccountId === v.accountId))
      c.addIssue({ code: 'custom', message: '서로 다른 출금·입금 계좌를 선택해 주세요.' });
    if (['income', 'expense', 'refund', 'debt_payment'].includes(v.kind) && !v.categoryId)
      c.addIssue({ code: 'custom', message: '카테고리를 선택해 주세요.' });
    if (v.paymentMethodId && !['expense', 'refund', 'debt_payment'].includes(v.kind))
      c.addIssue({ code: 'custom', message: '결제수단은 지출·환불·상환에만 지정할 수 있어요.' });
  });
export const accountSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['cash', 'bank']),
  openingBalance: moneySchema,
  openedOn: dateSchema,
  debitLabel: z.string().max(80).nullable().default(null),
  archived: z.boolean().default(false),
});
export const categorySchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(40),
  kind: z.enum(['income', 'expense']),
  favorite: z.boolean().default(false),
  essential: z.boolean().default(false),
  archived: z.boolean().default(false),
});
const dayOfMonth = z.number().int().min(1).max(31);
export const paymentMethodSchema = z
  .object({
    id: idSchema.optional(),
    name: z.string().trim().min(1, '이름을 입력해 주세요.').max(40),
    kind: z.enum(['cash', 'check', 'credit']),
    accountId: idSchema,
    closingDay: dayOfMonth.nullable().default(null),
    payDay: dayOfMonth.nullable().default(null),
    archived: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (v.kind === 'credit' && (!v.closingDay || !v.payDay))
      c.addIssue({ code: 'custom', message: '신용카드는 이용 마감일과 결제일을 입력해 주세요.' });
  })
  .transform((v) => (v.kind === 'credit' ? v : { ...v, closingDay: null, payDay: null }));
export const mutationSchema = z.object({
  key: idSchema,
  expectedVersion: z.number().int().positive().optional(),
});
