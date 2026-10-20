import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { saveDebt } from '@/modules/debts/server/service';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return saveDebt(ctx, body.input, mutationSchema.parse(body.meta));
  });
}
