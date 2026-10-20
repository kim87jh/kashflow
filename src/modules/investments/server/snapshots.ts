import 'server-only';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { SessionContext } from '@/lib/auth';
import { DomainError } from '@/lib/errors';
import { checkDatabaseError } from '@/lib/api';
import { todayInZone } from '@/modules/ledger/dates';
import type { MarketRefresh } from '@/modules/market/types';
import type { PortfolioValuation } from '../types';
import { getHoldings } from './holdings';
export type SnapshotWrite = { status: 'saved' | 'incomplete' | 'conflict'; date: string };
export async function saveValuationSnapshot(
  ctx: SessionContext,
  accountId: string,
  expectedHoldingsVersion: string,
  valuation: PortfolioValuation,
  market: MarketRefresh,
): Promise<SnapshotWrite> {
  const now = new Date(),
    date = todayInZone(now, ctx.timezone),
    fresh = (time: string, age: number) =>
      Number.isFinite(Date.parse(time)) &&
      +now - Date.parse(time) <= age &&
      Date.parse(time) <= +now + 30000;
  if (
    !valuation.complete ||
    valuation.totalKrw === null ||
    Object.keys(market.errors).length ||
    !fresh(market.fetchedAt, 300000) ||
    market.quotes.some((q) => q.stale || !fresh(q.fetchedAt, 90000)) ||
    (market.fx && (market.fx.stale || !fresh(market.fx.fetchedAt, 43200000)))
  )
    return { status: 'incomplete', date };
  const key = process.env.KASHFLOW_SNAPSHOT_SIGNING_KEY;
  if (!key || key.length < 64)
    throw new DomainError(
      'SNAPSHOT_CONFIG',
      '평가 이력 저장 설정이 필요합니다. 시세 조회 결과는 확인할 수 있습니다.',
      503,
    );
  const payload = JSON.stringify({
    owner: ctx.userId,
    accountId,
    date,
    totalKrw: valuation.totalKrw,
    complete: true,
    fingerprint: expectedHoldingsVersion,
    marketFetchedAt: market.fetchedAt,
    generatedAt: now.toISOString(),
  });
  const { data, error } = await ctx.supabase.rpc('save_valuation_snapshot', {
    p_payload: payload,
    p_signature: createHmac('sha256', key).update(payload).digest('hex'),
  });
  checkDatabaseError(error);
  return z
    .object({ status: z.enum(['saved', 'incomplete', 'conflict']), date: z.string() })
    .parse(data);
}
export async function getValuationHistory(ctx: SessionContext, accountId: string) {
  await getHoldings(ctx, accountId);
  const { data, error } = await ctx.supabase
    .from('valuation_snapshots')
    .select('date,totalKrw')
    .eq('accountId', accountId)
    .order('date');
  checkDatabaseError(error);
  return data ?? [];
}
