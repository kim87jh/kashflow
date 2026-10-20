import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { withLocalUsers } from '../support/local-users';
import { todayInZone } from '@/modules/ledger/dates';
async function seed(a: Parameters<Parameters<typeof withLocalUsers>[0]>[0]['a']) {
  const account = await a.client.rpc('save_entity', {
    p_entity: 'cash_accounts',
    p_key: randomUUID(),
    p_input: {
      name: '생활비',
      kind: 'bank',
      openingBalance: '100000',
      openedOn: '2026-01-01',
      debitLabel: null,
      archived: false,
    },
  });
  const category = await a.client.rpc('save_entity', {
    p_entity: 'categories',
    p_key: randomUUID(),
    p_input: { name: '구독', kind: 'expense', favorite: true, archived: false },
  });
  const first = todayInZone(new Date(), 'Asia/Seoul');
  const created = await a.client.rpc('save_schedule', {
    p_key: randomUUID(),
    p_schedule: {
      id: 'a' + randomUUID().slice(1),
      name: '구독',
      kind: 'subscription',
      accountId: account.data.id,
      toAccountId: null,
      categoryId: category.data.id,
    },
    p_revision: {
      effectiveFrom: first,
      firstOn: first,
      amount: '12000',
      interval: 'month',
      status: 'active',
    },
    p_exceptions: [],
  });
  expect(created.error).toBeNull();
  return {
    schedule: created.data,
    first,
    accountId: account.data.id,
    categoryId: category.data.id,
  };
}
it('동시 결제 확인은 거래 한 개이며 수정·삭제 후 회차가 복원된다', async () =>
  withLocalUsers(async ({ a }) => {
    const s = await seed(a);
    const input = {
      kind: 'expense',
      amount: '13000',
      occurredOn: s.first,
      accountId: s.accountId,
      categoryId: s.categoryId,
      toAccountId: null,
      memo: null,
      refundOfId: null,
      refundReason: null,
      occurrence: { source: 'schedule', sourceId: s.schedule.id, scheduledOn: s.first },
    };
    const results = await Promise.all(
      [1, 2].map(() =>
        a.client.rpc('settle_schedule', {
          p_ref: input.occurrence,
          p_entry: input,
          p_key: randomUUID(),
        }),
      ),
    );
    expect(results.filter((r) => r.error === null)).toHaveLength(1);
    const alias = { ...input.occurrence, sourceId: s.schedule.id.toUpperCase() };
    expect(
      (
        await a.client.rpc('settle_schedule', {
          p_ref: alias,
          p_entry: { ...input, occurrence: alias },
          p_key: randomUUID(),
        })
      ).error,
    ).not.toBeNull();
    const rows = await a.client.from('transactions').select('*');
    expect(rows.data).toHaveLength(1);
    const row = rows.data![0];
    const changed = await a.client.rpc('save_transaction', {
      p_input: { ...row, amount: '14000' },
      p_key: randomUUID(),
      p_expected_version: row.version,
    });
    expect(changed.error).toBeNull();
    const incomeCategory = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '수입', kind: 'income', favorite: false, archived: false },
    });
    const wrongKind = await a.client.rpc('save_transaction', {
      p_input: { ...changed.data, kind: 'income', categoryId: incomeCategory.data.id },
      p_key: randomUUID(),
      p_expected_version: changed.data.version,
    });
    expect(wrongKind.error).not.toBeNull();
    const unlinked = await a.client.rpc('save_transaction', {
      p_input: { ...changed.data, occurrence: null },
      p_key: randomUUID(),
      p_expected_version: changed.data.version,
    });
    expect(unlinked.error).toBeNull();
    const paidAgain = await a.client.rpc('settle_schedule', {
      p_ref: input.occurrence,
      p_entry: input,
      p_key: randomUUID(),
    });
    expect(paidAgain.error).toBeNull();
    expect(
      (
        await a.client.rpc('delete_entity', {
          p_entity: 'transactions',
          p_id: paidAgain.data.id,
          p_key: randomUUID(),
          p_expected_version: paidAgain.data.version,
        })
      ).error,
    ).toBeNull();
    const remaining = await a.client.from('transactions').select('occurrence');
    expect(remaining.data?.every((t) => t.occurrence === null)).toBe(true);
  }));
it('다른 사용자 회차 결제와 존재하지 않는 원래 예정일을 거부한다', async () =>
  withLocalUsers(async ({ a, b }) => {
    const s = await seed(a);
    const ref = { source: 'schedule', sourceId: s.schedule.id, scheduledOn: s.first };
    const entry = {
      kind: 'expense',
      amount: '12000',
      occurredOn: s.first,
      accountId: s.accountId,
      categoryId: s.categoryId,
      toAccountId: null,
      memo: null,
      refundOfId: null,
      refundReason: null,
      occurrence: ref,
    };
    expect(
      (await b.client.rpc('settle_schedule', { p_ref: ref, p_entry: entry, p_key: randomUUID() }))
        .error,
    ).not.toBeNull();
    const bad = { ...ref, scheduledOn: '2026-01-01' };
    expect(
      (
        await a.client.rpc('settle_schedule', {
          p_ref: bad,
          p_entry: { ...entry, occurrence: bad },
          p_key: randomUUID(),
        })
      ).error,
    ).not.toBeNull();
  }));
it('R1: 미래 변경 후 과거 회차는 원래 종류·계좌·분류로 결제한다', async () =>
  withLocalUsers(async ({ a }) => {
    const s = await seed(a),
      next = new Date(s.first + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + 1);
    const future = next.toISOString().slice(0, 10);
    const income = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '수입', kind: 'income', favorite: false, archived: false },
    });
    const changed = await a.client.rpc('save_schedule', {
      p_key: randomUUID(),
      p_expected_version: 1,
      p_schedule: { ...s.schedule, kind: 'income', categoryId: income.data.id },
      p_revision: {
        effectiveFrom: future,
        firstOn: s.first,
        interval: 'month',
        amount: '24000',
        status: 'active',
      },
      p_exceptions: [],
    });
    expect(changed.error).toBeNull();
    const raw = await a.client.rpc('get_kashflow_data');
    expect(raw.data.schedules[0].revisions[0]).toMatchObject({
      kind: 'subscription',
      accountId: s.accountId,
      categoryId: s.categoryId,
    });
    const paid = await a.client.rpc('settle_schedule', {
      p_key: randomUUID(),
      p_ref: { source: 'schedule', sourceId: s.schedule.id, scheduledOn: s.first },
      p_entry: {
        kind: 'expense',
        amount: '12000',
        occurredOn: s.first,
        accountId: s.accountId,
        toAccountId: null,
        categoryId: s.categoryId,
        memo: null,
        refundOfId: null,
        refundReason: null,
      },
    });
    expect(paid.error).toBeNull();
  }));
it('R4: 선결제 조건을 고정하고 해지·금액 변경·연결 해제 후에도 회차를 보존한다', async () =>
  withLocalUsers(async ({ a, b }) => {
    const s = await seed(a),
      future = new Date(s.first + 'T00:00:00Z');
    future.setUTCMonth(future.getUTCMonth() + 1);
    const on = future.toISOString().slice(0, 10),
      ref = { source: 'schedule', sourceId: s.schedule.id, scheduledOn: on };
    const entry = {
      kind: 'expense',
      amount: '13000',
      occurredOn: s.first,
      accountId: s.accountId,
      toAccountId: null,
      categoryId: s.categoryId,
      memo: null,
      refundOfId: null,
      refundReason: null,
    };
    const paid = await a.client.rpc('settle_schedule', {
      p_key: randomUUID(),
      p_ref: ref,
      p_entry: entry,
    });
    expect(paid.error).toBeNull();
    expect(
      (
        await a.client.rpc('save_schedule', {
          p_key: randomUUID(),
          p_expected_version: 1,
          p_schedule: s.schedule,
          p_revision: {
            effectiveFrom: s.first,
            firstOn: s.first,
            interval: 'month',
            amount: '24000',
            status: 'cancelled',
          },
          p_exceptions: [],
        })
      ).error,
    ).toBeNull();
    let raw = await a.client.rpc('get_kashflow_data');
    expect(raw.data.schedules[0].occurrences).toMatchObject([
      { scheduledOn: on, amount: '12000', kind: 'subscription' },
    ]);
    expect((await b.client.from('schedule_occurrences').select('*')).data).toEqual([]);
    expect(
      (await a.client.from('schedule_occurrences').update({ amount: '1' })).error,
    ).not.toBeNull();
    const unlink = await a.client.rpc('save_transaction', {
      p_key: randomUUID(),
      p_expected_version: 1,
      p_input: { ...paid.data, occurrence: null },
    });
    expect(unlink.error).toBeNull();
    expect(
      (
        await a.client.rpc('settle_schedule', {
          p_key: randomUUID(),
          p_ref: ref,
          p_entry: { ...unlink.data, occurrence: ref },
          p_expected_version: unlink.data.version,
        })
      ).error,
    ).toBeNull();
    raw = await a.client.rpc('get_kashflow_data');
    expect(raw.data.schedules[0].occurrences[0].amount).toBe('12000');
  }));
