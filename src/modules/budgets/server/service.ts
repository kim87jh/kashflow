import 'server-only';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { SessionContext } from '@/lib/auth';
import { checkDatabaseError, toJson } from '@/lib/api';
import type { MutationMeta } from '@/modules/ledger/types';
import { idSchema, moneySchema } from '@/modules/ledger/schema';
import { getRawData } from '@/modules/ledger/server/service';
import { calculateLedger } from '@/modules/ledger/calculate';
import { todayInZone } from '@/modules/ledger/dates';
import { summarizeBudget, resolveBudgetCap } from '../calculate';
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const ruleSchema = z.object({
  id: idSchema,
  categoryId: idSchema,
  cap: moneySchema.nullable(),
  capPercent: z.string().nullable().default(null),
  effectiveMonth: monthSchema,
  scope: z.enum(['month', 'default']),
  version: z.number().int().positive(),
});
export const percentSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,2})(\.\d{1,2})?$/, '비율은 소수점 둘째 자리까지 입력해 주세요.')
  .refine((v) => Number(v) > 0 && Number(v) <= 100, '비율은 0보다 크고 100 이하로 입력해 주세요.');
export const budgetInput = z
  .object({
    categoryId: idSchema,
    cap: moneySchema.nullable(),
    capPercent: percentSchema.nullable().default(null),
    effectiveMonth: monthSchema,
    scope: z.enum(['month', 'default']),
  })
  .refine((v) => v.cap === null || v.capPercent === null, '금액과 비율 중 하나만 입력해 주세요.');
export async function setBudget(
  ctx: SessionContext,
  input: z.input<typeof budgetInput>,
  meta: MutationMeta,
): Promise<void> {
  const parsed = budgetInput.parse(input),
    hash = createHash('sha256')
      .update(`${ctx.userId}:${parsed.categoryId}:${parsed.scope}:${parsed.effectiveMonth}`)
      .digest('hex');
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const { error } = await ctx.supabase.rpc('save_entity', {
    p_entity: 'budget_rules',
    p_input: toJson({ ...parsed, id }),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
}
export async function resetMonthlyBudget(
  ctx: SessionContext,
  categoryId: string,
  month: string,
  meta: MutationMeta,
): Promise<void> {
  const { data, error } = await ctx.supabase
    .from('budget_rules')
    .select('id')
    .eq('categoryId', categoryId)
    .eq('effectiveMonth', monthSchema.parse(month))
    .eq('scope', 'month')
    .maybeSingle();
  checkDatabaseError(error);
  if (data) {
    const result = await ctx.supabase.rpc('delete_entity', {
      p_entity: 'budget_rules',
      p_id: data.id,
      p_key: meta.key,
      p_expected_version: meta.expectedVersion ?? 0,
    });
    checkDatabaseError(result.error);
  }
}
export async function getBudgets(ctx: SessionContext, month: string) {
  monthSchema.parse(month);
  const data = await getRawData(ctx),
    totals = calculateLedger(
      data.accounts,
      data.transactions,
      todayInZone(new Date(), ctx.timezone),
      month,
    );
  const rules = z.array(ruleSchema).parse(data.budgets ?? []);
  return Object.fromEntries(
    data.categories
      .filter((c) => c.kind === 'expense')
      .map((c) => [
        c.id,
        summarizeBudget(resolveBudgetCap(rules, c.id, month), totals.categorySpent[c.id] ?? '0'),
      ]),
  );
}
