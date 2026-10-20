import { z } from 'zod';
import { api } from '@/lib/api';
import { getValuationHistory } from '@/modules/investments/server/snapshots';
export async function GET(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> },
) {
  return api(request, async (ctx) =>
    getValuationHistory(ctx, z.uuid().parse((await params).accountId)),
  );
}
