import { api } from '@/lib/api';
import { getLedger } from '@/modules/ledger/server/service';
import { todayInZone } from '@/modules/ledger/dates';
export async function GET(request: Request) {
  return api(request, async (ctx) => {
    const today = todayInZone(new Date(), ctx.timezone);
    return { ...(await getLedger(ctx, today.slice(0, 7))), today };
  });
}
