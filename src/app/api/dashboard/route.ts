import { api } from '@/lib/api';
import { todayInZone } from '@/modules/ledger/dates';
import { getDashboard } from '@/modules/forecast/server/service';
export async function GET(request: Request) {
  return api(request, (ctx) => getDashboard(ctx, todayInZone(new Date(), ctx.timezone)));
}
