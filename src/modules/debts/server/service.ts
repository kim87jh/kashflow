import 'server-only';
import { z } from 'zod';
import type { SessionContext } from '@/lib/auth';
import { checkDatabaseError, toJson } from '@/lib/api';
import { getRawData } from '@/modules/ledger/server/service';
import type { MutationMeta } from '@/modules/ledger/types';
import type { Debt, DebtTerms, DebtPayment } from '../types';
import {
  debtSchema,
  termsSchema,
  paymentSchema,
  debtRecord,
  paymentRecord,
  storedDebt,
} from '../schema';
import { projectDebt } from '../project';
export async function saveDebt(
  ctx: SessionContext,
  input: { debt: Omit<Debt, 'id' | 'version'> & { id?: string }; terms: DebtTerms },
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_debt', {
    p_debt: toJson(debtSchema.parse(input.debt)),
    p_terms: toJson(termsSchema.parse(input.terms)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return debtRecord.parse(data);
}
export async function saveDebtPayment(
  ctx: SessionContext,
  debtId: string,
  payment: Omit<DebtPayment, 'id' | 'transactionId'> & { id?: string },
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_debt_payment', {
    p_debt_id: debtId,
    p_payment: toJson(paymentSchema.parse(payment)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return paymentRecord.parse(data);
}
export async function getDebtItems(ctx: SessionContext, asOf: string) {
  const raw = await getRawData(ctx);
  return z
    .array(storedDebt)
    .parse(raw.debts ?? [])
    .flatMap((d) => projectDebt(d, d.terms, d.payments, asOf).items);
}
