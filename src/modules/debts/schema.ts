import { z } from 'zod';
import { idSchema, moneySchema, positiveMoney, dateSchema } from '@/modules/ledger/schema';
export const debtSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(1000),
  principal: moneySchema,
  originalPrincipal: moneySchema.nullable().default(null),
  basisOn: dateSchema,
  accountId: idSchema,
  categoryId: idSchema,
  paymentMethodId: idSchema.nullable().default(null),
  firstDueOn: dateSchema.nullable().default(null),
});
export const termsSchema = z.object({
  effectiveFrom: dateSchema,
  annualRatePct: z
    .string()
    .regex(/^(0|[1-9]\d*)(\.\d{1,8})?$/)
    .refine((v) => Number.isFinite(Number(v)) && Number(v) <= 1000, '연 이율을 확인해 주세요.'),
  monthlyPayment: positiveMoney,
  payDay: z.number().int().min(1).max(31),
});
export const paymentSchema = z.object({
  id: idSchema.optional(),
  paidOn: dateSchema,
  principal: moneySchema,
  interest: moneySchema,
  fee: moneySchema,
  kind: z.enum(['regular', 'extra']),
  scheduledOn: dateSchema.nullable(),
});
export const debtRecord = debtSchema.extend({ id: idSchema, version: z.number().int().positive() });
export const paymentRecord = paymentSchema.extend({
  id: idSchema,
  transactionId: idSchema,
  debtId: idSchema,
  version: z.number().int().positive(),
});
export const storedDebt = debtRecord.extend({
  terms: z.array(termsSchema),
  payments: z.array(paymentRecord),
});
/** A past installment confirmed (or un-confirmed) while adding or editing a debt. */
export const historyRowSchema = z.object({
  scheduledOn: dateSchema,
  paid: z.boolean(),
  principal: moneySchema,
  interest: moneySchema,
  fee: moneySchema,
});
