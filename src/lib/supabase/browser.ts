'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { Database } from './database.types';
export function browserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('서비스 연결을 준비하고 있습니다.');
  return createBrowserClient<Database>(url, key);
}
