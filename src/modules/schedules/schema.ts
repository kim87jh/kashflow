import { z } from 'zod';
import { idSchema, dateSchema, positiveMoney } from '@/modules/ledger/schema';
export const scheduleSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(1000),
  kind: z.enum([
    'subscription',
    'expense',
    'income',
    'refund',
    'transfer',
    'investment_in',
    'investment_out',
  ]),
  accountId: idSchema,
  toAccountId: idSchema.nullable().default(null),
  categoryId: idSchema.nullable().default(null),
});
export const revisionSchema = z.object({
  effectiveFrom: dateSchema,
  firstOn: dateSchema,
  interval: z.enum(['once', 'month', 'year']),
  amount: positiveMoney,
  status: z.enum(['active', 'paused', 'cancelled']),
});
export const exceptionSchema = z.object({
  originalOn: dateSchema,
  overrideOn: dateSchema.nullable(),
  skip: z.boolean(),
});
export const scheduleInput = z
  .object({
    schedule: scheduleSchema,
    revision: revisionSchema.nullable(),
    exceptions: z.array(exceptionSchema).max(500),
  })
  .superRefine((v, c) => {
    if (!v.schedule.id && !v.revision)
      c.addIssue({ code: 'custom', message: '첫 결제 조건을 입력해 주세요.' });
  });
export const scheduleRecord = scheduleSchema.extend({
  id: idSchema,
  version: z.number().int().positive(),
});
export const storedSchedule = scheduleRecord.extend({
  revisions: z.array(
    revisionSchema.extend({
      kind: scheduleSchema.shape.kind.optional(),
      accountId: idSchema.optional(),
      toAccountId: idSchema.nullable().optional(),
      categoryId: idSchema.nullable().optional(),
    }),
  ),
  occurrences: z
    .array(
      z.object({
        scheduledOn: dateSchema,
        dueOn: dateSchema,
        amount: positiveMoney,
        kind: scheduleSchema.shape.kind,
        accountId: idSchema,
        toAccountId: idSchema.nullable(),
        categoryId: idSchema.nullable(),
      }),
    )
    .default([]),
  exceptions: z.array(exceptionSchema),
});
