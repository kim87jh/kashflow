import 'server-only';
import type { SessionContext } from '@/lib/auth';
import { getRawData } from '@/modules/ledger/server/service';
import { makeDashboard, type DashboardSource } from '../snapshot';
export async function getDashboard(ctx: SessionContext, today: string) {
  return makeDashboard((await getRawData(ctx)) as unknown as DashboardSource, today);
}
