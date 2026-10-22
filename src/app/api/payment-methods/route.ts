import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { savePaymentMethod } from '@/modules/ledger/server/service';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return savePaymentMethod(ctx, body.input, mutationSchema.parse(body.meta));
  });
}
