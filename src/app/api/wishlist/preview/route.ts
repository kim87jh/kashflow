import { api } from '@/lib/api';
import { previewRequestSchema } from '@/modules/wishlist/schema';
import { fetchLinkPreview } from '@/modules/wishlist/server/fetch-preview';
// Only signed-in users may make the server fetch a page; api() enforces session and origin.
export async function POST(request: Request) {
  return api(request, async () => {
    const body = await request.json();
    return fetchLinkPreview(previewRequestSchema.parse(body.input).url);
  });
}
