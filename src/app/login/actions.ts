'use server';
import { redirect } from 'next/navigation';
import { serverClient } from '@/lib/supabase/server';
export async function signIn(data: FormData): Promise<void> {
  const email = String(data.get('email') || '').trim(),
    password = String(data.get('password') || '');
  if (!email || email.length > 254 || !password || password.length > 1024)
    redirect('/login?error=invalid');
  let invalid = false;
  try {
    const client = await serverClient();
    const { error } = await client.auth.signInWithPassword({ email, password });
    invalid = Boolean(error);
  } catch {
    redirect('/login?error=unavailable');
  }
  if (invalid) redirect('/login?error=invalid');
  redirect('/');
}
