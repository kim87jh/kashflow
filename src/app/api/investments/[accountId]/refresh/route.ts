import { z } from 'zod';
import { api } from '@/lib/api';
import { DomainError } from '@/lib/errors';
import { getHoldings } from '@/modules/investments/server/holdings';
import { valuePortfolio } from '@/modules/investments/value';
import { refreshMarket } from '@/modules/market/server/refresh';
import { saveValuationSnapshot } from '@/modules/investments/server/snapshots';
export async function POST(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> },
) {
  return api(request, async (ctx) => {
    const accountId = z.uuid().parse((await params).accountId),
      owned = await getHoldings(ctx, accountId),
      market = await refreshMarket(
        ctx,
        owned.instruments.map((i) => i.id),
        new Date(),
      ),
      valuation = valuePortfolio(owned.holdings, owned.instruments, market.quotes, market.fx);
    let snapshot;
    try {
      snapshot = await saveValuationSnapshot(ctx, accountId, owned.version, valuation, market);
    } catch (error) {
      if (error instanceof DomainError && error.code === 'SNAPSHOT_CONFIG')
        snapshot = { status: 'incomplete', message: error.message };
      else throw error;
    }
    return {
      version: owned.version,
      holdingVersions: owned.holdings
        .map((h) => `${h.id}:${h.version}`)
        .sort()
        .join(','),
      valuation,
      market,
      snapshot,
    };
  });
}
