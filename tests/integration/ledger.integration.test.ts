import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { withLocalUsers, type LocalTestUser } from '../support/local-users';
import { account, tx } from '../support/ledger-fixtures';
import { z } from 'zod';
const record = z.object({ id: z.string(), version: z.number() }).passthrough();
async function setup(user: LocalTestUser) {
  const a = await user.client.rpc('save_entity', {
    p_entity: 'cash_accounts',
    p_input: { ...account(), id: randomUUID() },
    p_key: randomUUID(),
  });
  expect(a.error).toBeNull();
  const c = await user.client.rpc('save_entity', {
    p_entity: 'categories',
    p_input: { name: '식비', kind: 'expense', favorite: true, archived: false },
    p_key: randomUUID(),
  });
  expect(c.error).toBeNull();
  return { account: record.parse(a.data), category: record.parse(c.data) };
}
describe('원장 저장과 접근 제어', () => {
  it('같은 요청은 한 번만 저장하며 다른 내용의 같은 키는 충돌한다', async () =>
    withLocalUsers(async ({ a }) => {
      const seed = await setup(a),
        key = randomUUID();
      const input = {
        ...tx(),
        id: randomUUID(),
        accountId: seed.account.id,
        categoryId: seed.category.id,
      };
      const first = await a.client.rpc('save_transaction', { p_input: input, p_key: key });
      expect(first.error).toBeNull();
      const again = await a.client.rpc('save_transaction', { p_input: input, p_key: key });
      expect(again.data).toEqual(first.data);
      const conflict = await a.client.rpc('save_transaction', {
        p_input: { ...input, amount: '20000' },
        p_key: key,
      });
      expect(conflict.error?.message).toContain('CONFLICT');
      const rows = await a.client.from('transactions').select('id');
      expect(rows.data).toHaveLength(1);
    }));
  it('다른 사용자 계좌와 분류를 연결하거나 읽을 수 없다', async () =>
    withLocalUsers(async ({ a, b }) => {
      const seed = await setup(a);
      const bad = await b.client.rpc('save_transaction', {
        p_input: {
          ...tx(),
          id: randomUUID(),
          accountId: seed.account.id,
          categoryId: seed.category.id,
        },
        p_key: randomUUID(),
      });
      expect(bad.error).not.toBeNull();
      expect((await b.client.from('cash_accounts').select('*')).data).toEqual([]);
    }));
  it('오래된 수정은 거부하고 직접 테이블 쓰기를 허용하지 않는다', async () =>
    withLocalUsers(async ({ a }) => {
      const seed = await setup(a);
      const update = await a.client.rpc('save_entity', {
        p_entity: 'cash_accounts',
        p_input: { ...account(), id: seed.account.id, name: '수정' },
        p_key: randomUUID(),
        p_expected_version: 1,
      });
      expect(update.error).toBeNull();
      const stale = await a.client.rpc('save_entity', {
        p_entity: 'cash_accounts',
        p_input: { ...account(), id: seed.account.id, name: '오래된 값' },
        p_key: randomUUID(),
        p_expected_version: 1,
      });
      expect(stale.error?.message).toContain('CONFLICT');
      const direct = await a.client
        .from('cash_accounts')
        .update({ name: '우회' })
        .eq('id', seed.account.id);
      expect(direct.error).not.toBeNull();
    }));
  it('환불 합계가 원거래를 초과하면 사유를 요구한다', async () =>
    withLocalUsers(async ({ a }) => {
      const seed = await setup(a);
      const expense = await a.client.rpc('save_transaction', {
        p_input: {
          ...tx(),
          id: randomUUID(),
          accountId: seed.account.id,
          categoryId: seed.category.id,
          amount: '10000',
        },
        p_key: randomUUID(),
      });
      const id = record.parse(expense.data).id;
      const refund = {
        ...tx(),
        id: randomUUID(),
        kind: 'refund',
        amount: '6000',
        accountId: seed.account.id,
        categoryId: seed.category.id,
        refundOfId: id,
      };
      expect(
        (await a.client.rpc('save_transaction', { p_input: refund, p_key: randomUUID() })).error,
      ).toBeNull();
      expect(
        (
          await a.client.rpc('save_transaction', {
            p_input: { ...refund, id: randomUUID() },
            p_key: randomUUID(),
          })
        ).error,
      ).not.toBeNull();
    }));
});
