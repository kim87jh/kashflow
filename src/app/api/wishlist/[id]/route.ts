import { api } from '@/lib/api';
import { idSchema, mutationSchema } from '@/modules/ledger/schema';
import { deleteWishlistItem } from '@/modules/wishlist/server/service';
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (ctx) => {
    const body = await request.json();
    await deleteWishlistItem(
      ctx,
      idSchema.parse((await params).id),
      mutationSchema.parse(body.meta),
    );
    return { deleted: true };
  });
}
