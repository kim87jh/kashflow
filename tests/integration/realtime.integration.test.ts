import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { withLocalUsers } from '../support/local-users';
import { subscribeUserChanges } from '@/lib/supabase/subscribe';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/database.types';
it(
  'Realtime은 실제 저장 이벤트를 같은 사용자에게 전달하고 타인 이벤트는 숨긴다',
  async () =>
    withLocalUsers(async ({ a, b }) => {
      const seen: string[] = [];
      const channel = a.client
        .channel('realtime-test-' + randomUUID())
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'cash_accounts' },
          (event) => seen.push(String(event.new.id)),
        );
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Realtime subscription timed out')),
            12000,
          );
          channel.subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              clearTimeout(timer);
              resolve();
            } else if (status === 'CHANNEL_ERROR') {
              clearTimeout(timer);
              reject(new Error('Realtime subscription rejected'));
            }
          });
        });
        const ownId = randomUUID(),
          otherId = randomUUID();
        for (const [user, id] of [
          [a, ownId],
          [b, otherId],
        ] as const) {
          const result = await user.client.rpc('save_entity', {
            p_entity: 'cash_accounts',
            p_key: randomUUID(),
            p_input: {
              id,
              name: '동기화 검증',
              kind: 'bank',
              openingBalance: '0',
              openedOn: '2026-10-01',
              debitLabel: null,
              archived: false,
            },
          });
          expect(result.error).toBeNull();
        }
        await expect.poll(() => seen, { timeout: 10000 }).toContain(ownId);
        expect(seen).not.toContain(otherId);
      } finally {
        await a.client.removeChannel(channel);
      }
    }),
  25000,
);
it(
  '화면과 같은 owner 필터 구독으로 거래 저장 변경을 전달한다',
  async () =>
    withLocalUsers(async ({ a }) => {
      let changes = 0;
      const stop = subscribeUserChanges(a.client as SupabaseClient<Database>, a.id, () => {
        changes++;
      });
      try {
        await expect.poll(() => changes, { timeout: 12000 }).toBeGreaterThan(0);
        const account = await a.client.rpc('save_entity', {
          p_entity: 'cash_accounts',
          p_key: randomUUID(),
          p_input: {
            name: '검증',
            kind: 'bank',
            openingBalance: '100000',
            openedOn: '2026-10-01',
            debitLabel: null,
            archived: false,
          },
        });
        const category = await a.client.rpc('save_entity', {
          p_entity: 'categories',
          p_key: randomUUID(),
          p_input: { name: '식비', kind: 'expense', favorite: true, archived: false },
        });
        await expect.poll(() => changes, { timeout: 10000 }).toBeGreaterThanOrEqual(3);
        const before = changes;
        const tx = await a.client.rpc('save_transaction', {
          p_key: randomUUID(),
          p_input: {
            kind: 'expense',
            accountId: account.data.id,
            categoryId: category.data.id,
            amount: '10000',
            occurredOn: '2026-10-20',
            toAccountId: null,
            memo: null,
            refundOfId: null,
            refundReason: null,
            occurrence: null,
          },
        });
        expect(tx.error).toBeNull();
        await expect.poll(() => changes, { timeout: 10000 }).toBeGreaterThan(before);
        const afterInsert = changes;
        expect(
          (
            await a.client.rpc('delete_entity', {
              p_entity: 'transactions',
              p_id: tx.data.id,
              p_key: randomUUID(),
              p_expected_version: tx.data.version,
            })
          ).error,
        ).toBeNull();
        await expect.poll(() => changes, { timeout: 10000 }).toBeGreaterThan(afterInsert);
      } finally {
        stop();
      }
    }),
  30000,
);
