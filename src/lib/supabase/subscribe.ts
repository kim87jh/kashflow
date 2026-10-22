import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
const workspaceTables = [
  'cash_accounts',
  'categories',
  'transactions',
  'budget_rules',
  'schedules',
  'schedule_revisions',
  'schedule_exceptions',
  'debts',
  'debt_terms',
  'debt_payments',
  'investment_accounts',
  'holdings',
] as const;
export function subscribeUserChanges(
  client: SupabaseClient<Database>,
  userId: string,
  onChange: () => void,
  tables: readonly string[] = workspaceTables,
): () => void {
  let cancelled = false;
  const channel = client.channel(
    `${tables === workspaceTables ? 'workspace' : tables.join('+')}:${userId}:${crypto.randomUUID()}`,
    {
      config: { postgres_changes_options: { wait: true } },
    },
  );
  for (const table of tables)
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `user_id=eq.${userId}` },
      onChange,
    );
  channel.on('system', {}, (payload) => {
    if (payload.extension === 'postgres_changes' && payload.status === 'ok') onChange();
  });
  void (async () => {
    const { data } = await client.auth.getSession();
    if (cancelled || !data.session) return;
    await client.realtime.setAuth(data.session.access_token);
    if (!cancelled)
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') onChange();
      });
  })();
  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}
