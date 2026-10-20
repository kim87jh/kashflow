import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { saveCashAccount } from '@/modules/ledger/server/service';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return saveCashAccount(ctx, body.input, mutationSchema.parse(body.meta));
  });
}
