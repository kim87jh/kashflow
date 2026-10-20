import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { saveInvestmentAccount } from '@/modules/investments/server/holdings';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return saveInvestmentAccount(ctx, body.input, mutationSchema.parse(body.meta));
  });
}
