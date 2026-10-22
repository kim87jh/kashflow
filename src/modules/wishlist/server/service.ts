import 'server-only';
import { z } from 'zod';
import type { SessionContext } from '@/lib/auth';
import type { MutationMeta } from '@/modules/ledger/types';
import { checkDatabaseError, toJson } from '@/lib/api';
import { wishlistItemSchema, wishlistRecord } from '../schema';
import type { WishlistInput } from '../types';

export async function getWishlist(ctx: SessionContext) {
  const { data, error } = await ctx.supabase.rpc('get_wishlist');
  checkDatabaseError(error);
  return z.array(wishlistRecord).parse(data ?? []);
}
export async function saveWishlistItem(
  ctx: SessionContext,
  input: WishlistInput,
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('save_wishlist_item', {
    p_input: toJson(wishlistItemSchema.parse(input)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return wishlistRecord.parse(data);
}
export async function deleteWishlistItem(ctx: SessionContext, id: string, meta: MutationMeta) {
  const { error } = await ctx.supabase.rpc('delete_entity', {
    p_entity: 'wishlist_items',
    p_id: id,
    p_key: meta.key,
    p_expected_version: meta.expectedVersion ?? 0,
  });
  checkDatabaseError(error);
}
