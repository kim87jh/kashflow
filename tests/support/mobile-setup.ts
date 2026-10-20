import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { LocalTestUser } from './local-users';
import { todayInZone } from '@/modules/ledger/dates';
export async function mobileSetup(a: LocalTestUser) {
  const today = todayInZone(new Date(), 'Asia/Seoul'),
    account = await a.client.rpc('save_entity', {
      p_entity: 'cash_accounts',
      p_key: randomUUID(),
      p_input: {
        name: '생활비',
        kind: 'bank',
        openingBalance: '1000000',
        openedOn: today,
        debitLabel: null,
        archived: false,
      },
    }),
    category = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '식비', kind: 'expense', favorite: true, archived: false },
    });
  expect(account.error).toBeNull();
  expect(category.error).toBeNull();
  return { accountId: account.data.id, categoryId: category.data.id, today };
}
