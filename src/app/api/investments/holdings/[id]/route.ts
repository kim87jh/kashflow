import { api } from '@/lib/api';
import { idSchema, mutationSchema } from '@/modules/ledger/schema';
import { deleteHolding } from '@/modules/investments/server/holdings';
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (ctx) => {
    const body = await request.json();
    await deleteHolding(ctx, idSchema.parse((await params).id), mutationSchema.parse(body.meta));
    return { deleted: true };
  });
}
