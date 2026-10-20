import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
export interface LocalTestUser {
  id: string;
  email: string;
  password: string;
  client: SupabaseClient;
}
export interface LocalUsers {
  a: LocalTestUser;
  b: LocalTestUser;
}
export function localConfig() {
  const result = JSON.parse(readFileSync('.cache/local-backend/config.json', 'utf8'));
  const url = result.url as string;
  if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname))
    throw new Error('테스트는 로컬 Supabase에서만 실행할 수 있습니다.');
  return { url, key: result.key as string, adminKey: result.adminKey as string };
}
export async function withLocalUsers(run: (users: LocalUsers) => Promise<void>) {
  const config = localConfig();
  const admin = createClient(config.url, config.adminKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const created: LocalTestUser[] = [];
  try {
    for (let i = 0; i < 2; i++) {
      const email = `kashflow-test-${randomUUID()}@example.com`,
        password = randomUUID() + randomUUID();
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error || !data.user) throw new Error('로컬 테스트 계정 생성 실패');
      const client = createClient(config.url, config.key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      created.push({ id: data.user.id, email, password, client });
      const login = await client.auth.signInWithPassword({ email, password });
      if (login.error) throw new Error('로컬 테스트 로그인 실패');
    }
    await run({ a: created[0], b: created[1] });
  } finally {
    for (const user of created) await admin.auth.admin.deleteUser(user.id);
  }
}
