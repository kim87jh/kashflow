import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
export function subscribeUserChanges(
  client: SupabaseClient<Database>,
  userId: string,
  onChange: () => void,
): () => void {
  let cancelled = false;
  const channel = client.channel(`workspace:${userId}:${crypto.randomUUID()}`, {
    config: { postgres_changes_options: { wait: true } },
  });
  for (const table of [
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
  ])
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
