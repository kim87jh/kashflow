'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browserClient } from '@/lib/supabase/browser';
import { subscribeUserChanges } from '@/lib/supabase/subscribe';
import { requestJson } from '@/lib/client-request';
import type { WishlistItem } from '../types';
export function useWishlist(userId: string) {
  const [items, setItems] = useState<WishlistItem[] | null>(null),
    [error, setError] = useState<string | null>(null),
    sequence = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const next = await requestJson<{ items: WishlistItem[] }>('/api/wishlist');
      if (seq === sequence.current) {
        setItems(next.items);
        setError(null);
      }
    } catch (e) {
      if (seq === sequence.current)
        setError(e instanceof Error ? e.message : '위시리스트를 불러오지 못했습니다.');
    }
  }, []);
  useEffect(() => {
    void refresh();
    const unsubscribe = subscribeUserChanges(browserClient(), userId, () => void refresh(), [
      'wishlist_items',
    ]);
    const focus = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      ++sequence.current;
      unsubscribe();
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [userId, refresh]);
  return { items, error, refresh };
}
