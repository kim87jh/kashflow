import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serverClient } from './supabase/server';
import type { Database } from './supabase/database.types';
import { DomainError } from './errors';
export type SessionContext = {
  userId: string;
  timezone: string;
  supabase: SupabaseClient<Database>;
};
export async function getSessionContext(): Promise<SessionContext | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
    return null;
  const supabase = await serverClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('timezone')
    .eq('id', user.id)
    .maybeSingle();
  return { userId: user.id, timezone: profile?.timezone || 'Asia/Seoul', supabase };
}
export async function requireSessionContext(): Promise<SessionContext> {
  const ctx = await getSessionContext();
  if (!ctx) throw new DomainError('UNAUTHENTICATED', '로그인이 필요합니다.', 401);
  return ctx;
}
