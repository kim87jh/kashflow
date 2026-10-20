import { cookies } from 'next/headers';
import { hasSameOrigin } from '@/lib/request-origin';
import { serverClient } from '@/lib/supabase/server';
export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!hasSameOrigin(request))
    return Response.json({ message: '허용되지 않은 요청입니다.' }, { status: 403, headers });
  const client = await serverClient();
  await client.auth.signOut({ scope: 'local' });
  const store = await cookies();
  for (const cookie of store.getAll())
    if (cookie.name.startsWith('sb-')) store.set(cookie.name, '', { path: '/', maxAge: 0 });
  return Response.json({ ok: true }, { headers });
}
