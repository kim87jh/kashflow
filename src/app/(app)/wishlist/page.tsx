import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { WishlistPage } from '@/modules/wishlist/ui/wishlist-page';
export default async function Page() {
  const ctx = await getSessionContext();
  if (!ctx) redirect('/login');
  return <WishlistPage userId={ctx.userId} />;
}
