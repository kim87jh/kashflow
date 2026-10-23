import { z } from 'zod';
import { idSchema, dateSchema, positiveMoney } from '@/modules/ledger/schema';
import { checkFxPair, fxFields } from '@/modules/fx/currency';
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
  paymentMethodId: idSchema.nullable().default(null),
});
export const revisionSchema = z.object({
  effectiveFrom: dateSchema,
  firstOn: dateSchema,
  interval: z.enum(['once', 'month', 'year']),
  amount: positiveMoney,
  status: z.enum(['active', 'paused', 'cancelled']),
  ...fxFields,
});
export const exceptionSchema = z.object({
  originalOn: dateSchema,
  overrideOn: dateSchema.nullable(),
  skip: z.boolean(),
});
/** A plan's price in KRW plus the optional original currency. */
const planPrice = z
  .object({ amount: positiveMoney, ...fxFields })
  .superRefine((v, c) => checkFxPair(v, c));
/**
 * Plan change: on `changedOn` an optional one-time charge (e.g. the prorated difference for an
 * upgrade), then the new plan from `next.firstOn` at the new interval and price.
 */
export const planChangeSchema = z
  .object({
    changedOn: dateSchema,
    charge: planPrice.nullable(),
    next: z
      .object({
        firstOn: dateSchema,
        interval: z.enum(['month', 'year']),
        amount: positiveMoney,
        ...fxFields,
      })
      .superRefine((v, c) => checkFxPair(v, c)),
  })
  .superRefine((v, c) => {
    if (v.next.firstOn <= v.changedOn)
      c.addIssue({ code: 'custom', message: '새 요금제의 첫 결제일은 변경일 이후여야 해요.' });
  });
export const scheduleInput = z
  .object({
    schedule: scheduleSchema,
    revision: revisionSchema.nullable(),
    exceptions: z.array(exceptionSchema).max(500),
    /** Applied right after saving, e.g. when a new subscription was already upgraded. */
    planChange: planChangeSchema.nullable().default(null),
  })
  .superRefine((v, c) => {
    if (!v.schedule.id && !v.revision)
      c.addIssue({ code: 'custom', message: '첫 결제 조건을 입력해 주세요.' });
    if (v.revision) checkFxPair(v.revision, c);
    if (v.schedule.paymentMethodId && !['subscription', 'expense'].includes(v.schedule.kind))
      c.addIssue({ code: 'custom', message: '카드 결제는 구독과 정기 지출에만 지정할 수 있어요.' });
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
      paymentMethodId: idSchema.nullable().optional(),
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
        paymentMethodId: idSchema.nullable().default(null),
      }),
    )
    .default([]),
  exceptions: z.array(exceptionSchema),
});
