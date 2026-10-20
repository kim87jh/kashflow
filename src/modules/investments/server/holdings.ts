import 'server-only';
import { createHash } from 'node:crypto';
import type { Holding } from '../types';
export function fingerprintHoldings(holdings: Holding[]): string {
  return createHash('sha256')
    .update(
      holdings
        .toSorted((a, b) => a.id.localeCompare(b.id))
        .map((h) => `${h.id}:${h.version}`)
        .join(','),
    )
    .digest('hex');
}
import { z } from 'zod';
import type { SessionContext } from '@/lib/auth';
import type { MutationMeta } from '@/modules/ledger/types';
import { DomainError } from '@/lib/errors';
import { checkDatabaseError, toJson } from '@/lib/api';
import { getRawData } from '@/modules/ledger/server/service';
import {
  holdingSchema,
  holdingRecord,
  instrumentInput,
  instrumentRecord,
  investmentAccountSchema,
  accountRecord,
} from '../schema';
export async function getHoldings(ctx: SessionContext, accountId?: string) {
  const raw = await getRawData(ctx),
    accounts = z.array(accountRecord).parse(raw.investmentAccounts ?? []);
  if (accountId && !accounts.some((a) => a.id === accountId))
    throw new DomainError('NOT_FOUND', '투자 계좌를 찾을 수 없습니다.', 404);
  const holdings = z
      .array(holdingRecord)
      .parse(raw.holdings ?? [])
      .filter((h) => !accountId || h.accountId === accountId),
    ids = new Set(holdings.map((h) => h.instrumentId));
  const instruments = z
    .array(instrumentRecord)
    .parse(raw.instruments ?? [])
    .filter((i) => ids.has(i.id));
  return { holdings, instruments, version: fingerprintHoldings(holdings) };
}
export async function registerInstrument(ctx: SessionContext, input: unknown) {
  const { data, error } = await ctx.supabase.rpc('register_instrument', {
    p_input: toJson(instrumentInput.parse(input)),
  });
  checkDatabaseError(error);
  return instrumentRecord.parse(data);
}
export async function saveHolding(
  ctx: SessionContext,
  input: Omit<Holding, 'id' | 'version'> & { id?: string },
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_holding', {
    p_input: toJson(holdingSchema.parse(input)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return holdingRecord.parse(data);
}
export async function deleteHolding(ctx: SessionContext, id: string, meta: MutationMeta) {
  const { error } = await ctx.supabase.rpc('delete_holding', {
    p_id: id,
    p_key: meta.key,
    p_expected_version: meta.expectedVersion ?? 0,
  });
  checkDatabaseError(error);
}
export async function saveInvestmentAccount(
  ctx: SessionContext,
  input: z.input<typeof investmentAccountSchema>,
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_investment_account', {
    p_input: toJson(investmentAccountSchema.parse(input)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return accountRecord.parse(data);
}
