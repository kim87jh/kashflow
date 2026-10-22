import type { z } from 'zod';
import type { wishlistItemSchema, wishlistRecord, wishlistStatuses } from './schema';
export type WishlistStatus = (typeof wishlistStatuses)[number];
export type WishlistInput = z.input<typeof wishlistItemSchema>;
export type WishlistItem = z.infer<typeof wishlistRecord>;
export type LinkPreview = {
  url: string;
  imageUrl: string | null;
  title: string | null;
  price: string | null;
};
