import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { withLocalUsers, type LocalTestUser } from '../support/local-users';
import { todayInZone } from '@/modules/ledger/dates';
import { projectDebt } from '@/modules/debts/project';
async function seed(a: LocalTestUser) {
  const today = todayInZone(new Date(), 'Asia/Seoul');
  const account = await a.client.rpc('save_entity', {
    p_entity: 'cash_accounts',
    p_key: randomUUID(),
    p_input: {
      name: '생활비',
      kind: 'bank',
      openingBalance: '100000',
      openedOn: today,
      debitLabel: null,
      archived: false,
    },
  });
  const category = await a.client.rpc('save_entity', {
    p_entity: 'categories',
    p_key: randomUUID(),
    p_input: { name: '상환', kind: 'expense', favorite: true, archived: false },
  });
  const result = await a.client.rpc('save_debt', {
    p_key: randomUUID(),
    p_debt: {
      name: '대출',
      principal: '100000',
      originalPrincipal: null,
      basisOn: today,
      accountId: account.data.id,
      categoryId: category.data.id,
    },
    p_terms: {
      effectiveFrom: today,
      annualRatePct: '12',
      monthlyPayment: '51000',
      payDay: Number(today.slice(8)),
    },
  });
  expect(result.error).toBeNull();
  return { debt: result.data, today };
}
it('상환을 원자적·중복 없이 기록하고 수정·삭제로 거래와 원금을 함께 복원한다', async () =>
  withLocalUsers(async ({ a }) => {
    const { debt, today } = await seed(a),
      key = randomUUID(),
      input = {
        paidOn: today,
        principal: '20000',
        interest: '1000',
        fee: '100',
        kind: 'regular',
        scheduledOn: today,
      };
    const first = await a.client.rpc('save_debt_payment', {
      p_debt_id: debt.id,
      p_payment: input,
      p_key: key,
    });
    expect(first.error).toBeNull();
    const again = await a.client.rpc('save_debt_payment', {
      p_debt_id: debt.id,
      p_payment: input,
      p_key: key,
    });
    expect(again.data).toEqual(first.data);
    let transactions = await a.client.from('transactions').select('*');
    expect(transactions.data).toHaveLength(1);
    expect(transactions.data![0].amount).toBe('21100');
    const raw = await a.client.rpc('get_kashflow_data');
    const saved = raw.data.debts[0];
    expect(projectDebt(saved, saved.terms, saved.payments, today).outstanding).toBe('80000');
    expect(
      (
        await a.client.rpc('delete_debt', {
          p_id: debt.id,
          p_key: randomUUID(),
          p_expected_version: saved.version,
        })
      ).error?.message,
    ).toContain('DEBT_HAS_PAYMENTS');
    const changed = await a.client.rpc('save_debt_payment', {
      p_debt_id: debt.id,
      p_payment: { ...input, id: first.data.id, principal: '30000' },
      p_key: randomUUID(),
      p_expected_version: first.data.version,
    });
    expect(changed.error).toBeNull();
    const stale = await a.client.rpc('save_debt_payment', {
      p_debt_id: debt.id,
      p_payment: { ...input, id: first.data.id },
      p_key: randomUUID(),
      p_expected_version: first.data.version,
    });
    expect(stale.error?.message).toContain('CONFLICT');
    transactions = await a.client.from('transactions').select('*');
    expect(transactions.data![0].amount).toBe('31100');
    expect(
      (
        await a.client.rpc('delete_entity', {
          p_entity: 'transactions',
          p_id: changed.data.transactionId,
          p_key: randomUUID(),
          p_expected_version: changed.data.version,
        })
      ).error,
    ).toBeNull();
    const deleted = await a.client.rpc('get_kashflow_data');
    expect(deleted.data.debts[0].payments).toEqual([]);
    expect(deleted.data.transactions).toEqual([]);
  }));
it('상환 이력 없는 부채만 삭제하고 같은 삭제 요청은 재전송할 수 있다', async () =>
  withLocalUsers(async ({ a, b }) => {
    const { debt } = await seed(a),
      key = randomUUID();
    expect(
      (
        await b.client.rpc('delete_debt', {
          p_id: debt.id,
          p_key: randomUUID(),
          p_expected_version: debt.version,
        })
      ).error,
    ).not.toBeNull();
    const args = { p_id: debt.id, p_key: key, p_expected_version: debt.version };
    expect((await a.client.rpc('delete_debt', args)).error).toBeNull();
    expect((await a.client.rpc('delete_debt', args)).error).toBeNull();
    expect((await a.client.from('debts').select('id')).data).toEqual([]);
    expect((await a.client.from('debt_terms').select('id')).data).toEqual([]);
  }));
it('음수·0원·과다 상환과 타인 부채는 어느 쪽에도 부분 저장하지 않는다', async () =>
  withLocalUsers(async ({ a, b }) => {
    const { debt, today } = await seed(a);
    for (const principal of ['-1', '0', '100001']) {
      const result = await a.client.rpc('save_debt_payment', {
        p_debt_id: debt.id,
        p_key: randomUUID(),
        p_payment: {
          paidOn: today,
          principal,
          interest: '0',
          fee: '0',
          kind: 'extra',
          scheduledOn: null,
        },
      });
      expect(result.error).not.toBeNull();
    }
    expect(
      (
        await b.client.rpc('save_debt_payment', {
          p_debt_id: debt.id,
          p_key: randomUUID(),
          p_payment: {
            paidOn: today,
            principal: '1000',
            interest: '0',
            fee: '0',
            kind: 'extra',
            scheduledOn: null,
          },
        })
      ).error,
    ).not.toBeNull();
    expect((await a.client.from('transactions').select('id')).data).toEqual([]);
    expect((await a.client.from('debt_payments').select('id')).data).toEqual([]);
    expect((await b.client.from('debts').select('*')).data).toEqual([]);
  }));
it('같은 정기 회차의 동시 상환은 한 건이며 일반 거래 API로 상환 상세를 우회하지 못한다', async () =>
  withLocalUsers(async ({ a }) => {
    const { debt, today } = await seed(a),
      payment = {
        paidOn: today,
        principal: '20000',
        interest: '1000',
        fee: '0',
        kind: 'regular',
        scheduledOn: today,
      };
    const results = await Promise.all(
      [1, 2].map(() =>
        a.client.rpc('save_debt_payment', {
          p_debt_id: debt.id,
          p_payment: payment,
          p_key: randomUUID(),
        }),
      ),
    );
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    const tx = await a.client.from('transactions').select('*').single();
    expect(
      (
        await a.client.rpc('save_transaction', {
          p_input: { ...tx.data, amount: '50000' },
          p_key: randomUUID(),
          p_expected_version: tx.data!.version,
        })
      ).error,
    ).not.toBeNull();
    expect(
      (
        await a.client.rpc('save_transaction', {
          p_input: { ...tx.data, kind: 'expense', occurrence: null },
          p_key: randomUUID(),
          p_expected_version: tx.data!.version,
        })
      ).error,
    ).not.toBeNull();
    expect((await a.client.from('transactions').select('id')).data).toHaveLength(1);
    expect((await a.client.from('debt_payments').select('id')).data).toHaveLength(1);
  }));
