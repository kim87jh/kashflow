import { api } from '@/lib/api';
import { idSchema, mutationSchema } from '@/modules/ledger/schema';
import { saveDebtPayment } from '@/modules/debts/server/service';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return saveDebtPayment(
      ctx,
      idSchema.parse((await params).id),
      body.input,
      mutationSchema.parse(body.meta),
    );
  });
}
