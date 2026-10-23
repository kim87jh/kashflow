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
import { historyRowSchema } from '../schema';
import { derivedKey } from '@/lib/derived-key';
import { DomainError } from '@/lib/errors';
import { todayInZone } from '@/modules/ledger/dates';
export async function saveDebt(
  ctx: SessionContext,
  input: {
    debt: Omit<Debt, 'id' | 'version'> & { id?: string };
    terms: DebtTerms;
    history?: unknown[];
  },
  meta: MutationMeta,
) {
  const history = z
    .array(historyRowSchema)
    .max(1200)
    .parse(input.history ?? []);
  const { data, error } = await ctx.supabase.rpc('save_debt', {
    p_debt: toJson(debtSchema.parse(input.debt)),
    p_terms: toJson(termsSchema.parse(input.terms)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  const saved = debtRecord.parse(data);
  if (history.length) await syncHistory(ctx, saved.id, history, meta.key);
  return saved;
}
/**
 * Brings recorded payments for past installments in line with the confirmed rows: paid rows are
 * recorded (or corrected) on their due date, unpaid rows lose their recorded payment.
 */
async function syncHistory(
  ctx: SessionContext,
  debtId: string,
  rows: z.infer<typeof historyRowSchema>[],
  key: string,
) {
  const today = todayInZone(new Date(), ctx.timezone);
  const raw = await getRawData(ctx);
  const debt = z
    .array(storedDebt)
    .parse(raw.debts ?? [])
    .find((d) => d.id === debtId);
  if (!debt) throw new DomainError('NOT_FOUND', '항목을 찾을 수 없습니다.', 404);
  const recorded = (on: string) =>
    debt.payments.find((p) => p.kind === 'regular' && p.scheduledOn === on);
  const sorted = rows
    .filter((r) => r.scheduledOn <= today)
    .toSorted((a, b) => a.scheduledOn.localeCompare(b.scheduledOn));
  // Removals first, so corrections and new rows are checked against the right balance.
  for (const row of sorted) {
    const payment = recorded(row.scheduledOn);
    if (row.paid || !payment) continue;
    const version = raw.transactions.find((t) => t.id === payment.transactionId)?.version;
    const { error } = await ctx.supabase.rpc('delete_entity', {
      p_entity: 'transactions',
      p_id: payment.transactionId,
      p_key: derivedKey(key, 'history-remove', payment.id),
      p_expected_version: version ?? payment.version,
    });
    checkDatabaseError(error);
  }
  for (const row of sorted) {
    if (!row.paid) continue;
    const payment = recorded(row.scheduledOn);
    const total = BigInt(row.principal) + BigInt(row.interest) + BigInt(row.fee);
    if (total <= 0n) continue;
    if (
      payment &&
      payment.principal === row.principal &&
      payment.interest === row.interest &&
      payment.fee === row.fee
    )
      continue;
    await saveDebtPayment(
      ctx,
      debtId,
      {
        id: payment?.id,
        paidOn: payment?.paidOn ?? row.scheduledOn,
        principal: row.principal,
        interest: row.interest,
        fee: row.fee,
        kind: 'regular',
        scheduledOn: row.scheduledOn,
      },
      {
        key: derivedKey(key, 'history', row.scheduledOn, payment?.id ?? 'new'),
        expectedVersion: payment?.version,
      },
    );
  }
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
