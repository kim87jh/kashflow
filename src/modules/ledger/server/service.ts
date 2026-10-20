import 'server-only';
import { z } from 'zod';
import type { SessionContext } from '@/lib/auth';
import { checkDatabaseError, toJson } from '@/lib/api';
import type {
  CashAccountInput,
  CategoryInput,
  TransactionInput,
  MutationMeta,
  LedgerSnapshot,
} from '../types';
import { accountSchema, categorySchema, transactionSchema } from '../schema';
import { calculateLedger } from '../calculate';
import { todayInZone } from '../dates';
export const accountRecord = accountSchema.extend({
  id: z.uuid(),
  version: z.number().int().positive(),
});
export const categoryRecord = categorySchema.extend({
  id: z.uuid(),
  version: z.number().int().positive(),
});
export const transactionRecord = transactionSchema.and(
  z.object({ id: z.uuid(), version: z.number().int().positive() }),
);
export const dataSchema = z
  .object({
    accounts: z.array(accountRecord),
    categories: z.array(categoryRecord),
    transactions: z.array(transactionRecord),
  })
  .passthrough();
export async function getRawData(ctx: SessionContext) {
  const { data, error } = await ctx.supabase.rpc('get_kashflow_data');
  checkDatabaseError(error);
  return dataSchema.parse(data);
}
export async function getLedger(ctx: SessionContext, month: string): Promise<LedgerSnapshot> {
  const data = await getRawData(ctx);
  return {
    ...data,
    totals: calculateLedger(
      data.accounts,
      data.transactions,
      todayInZone(new Date(), ctx.timezone),
      month,
    ),
  };
}
export async function saveCashAccount(
  ctx: SessionContext,
  input: CashAccountInput,
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_entity', {
    p_entity: 'cash_accounts',
    p_input: toJson(accountSchema.parse(input)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return accountRecord.parse(data);
}
export async function saveCategory(ctx: SessionContext, input: CategoryInput, meta: MutationMeta) {
  const { data, error } = await ctx.supabase.rpc('save_entity', {
    p_entity: 'categories',
    p_input: toJson(categorySchema.parse(input)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return categoryRecord.parse(data);
}
export async function saveTransaction(
  ctx: SessionContext,
  input: TransactionInput,
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_transaction', {
    p_input: toJson(transactionSchema.parse(input)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return transactionRecord.parse(data);
}
export async function deleteTransaction(ctx: SessionContext, id: string, meta: MutationMeta) {
  const { error } = await ctx.supabase.rpc('delete_entity', {
    p_entity: 'transactions',
    p_id: id,
    p_key: meta.key,
    p_expected_version: meta.expectedVersion ?? 0,
  });
  checkDatabaseError(error);
}
