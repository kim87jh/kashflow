import { api } from '@/lib/api';
import { mutationSchema } from '@/modules/ledger/schema';
import { getWishlist, saveWishlistItem } from '@/modules/wishlist/server/service';
export async function GET(request: Request) {
  return api(request, async (ctx) => ({ items: await getWishlist(ctx) }));
}
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json();
    return saveWishlistItem(ctx, body.input, mutationSchema.parse(body.meta));
  });
}
