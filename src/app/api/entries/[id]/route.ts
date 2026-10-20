import { api } from '@/lib/api';
import { idSchema, mutationSchema } from '@/modules/ledger/schema';
import { deleteTransaction } from '@/modules/ledger/server/service';
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (ctx) => {
    const { id } = await params;
    const body = await request.json();
    await deleteTransaction(ctx, idSchema.parse(id), mutationSchema.parse(body.meta));
    return { deleted: true };
  });
}
