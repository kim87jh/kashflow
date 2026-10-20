import { api, checkDatabaseError } from '@/lib/api';
import { mutationSchema, idSchema } from '@/modules/ledger/schema';
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (ctx) => {
    const body = await request.json(),
      meta = mutationSchema.parse(body.meta);
    const { data, error } = await ctx.supabase.rpc('delete_debt', {
      p_id: idSchema.parse((await params).id),
      p_key: meta.key,
      p_expected_version: meta.expectedVersion ?? 0,
    });
    checkDatabaseError(error);
    return data;
  });
}
