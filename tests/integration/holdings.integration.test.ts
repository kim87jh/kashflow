import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { withLocalUsers, type LocalTestUser } from '../support/local-users';
import { fingerprintHoldings } from '@/modules/investments/server/holdings';
async function account(a: LocalTestUser) {
  const result = await a.client.rpc('save_investment_account', {
    p_input: { name: '증권 계좌', kind: 'brokerage', archived: false },
    p_key: randomUUID(),
  });
  expect(result.error).toBeNull();
  return result.data;
}
async function register(a: LocalTestUser, providerId = 'AAPL', crypto = false) {
  const result = await a.client.rpc('register_instrument', {
    p_input: {
      assetClass: crypto ? 'crypto' : 'us_stock',
      exchange: crypto ? 'COINGECKO' : 'NASDAQ',
      code: crypto ? 'PAY' : 'AAPL',
      providerId,
      name: providerId,
      currency: crypto ? 'KRW' : 'USD',
      newsAliases: [],
    },
  });
  expect(result.error).toBeNull();
  return result.data;
}
it('보유는 정밀 문자열·중복 방지·CAS를 지키며 현금 거래를 만들지 않는다', async () =>
  withLocalUsers(async ({ a }) => {
    const acc = await account(a),
      asset = await register(a),
      input = {
        accountId: acc.id,
        instrumentId: asset.id,
        quantity: '0.000000000000000001',
        averageCost: '100.000000000001',
        label: null,
      },
      key = randomUUID();
    const first = await a.client.rpc('save_holding', { p_input: input, p_key: key });
    expect(first.error).toBeNull();
    const again = await a.client.rpc('save_holding', { p_input: input, p_key: key });
    expect(again.data).toEqual(first.data);
    expect(first.data.quantity).toBe(input.quantity);
    const changed = await a.client.rpc('save_holding', {
      p_input: { ...input, id: first.data.id, quantity: '2' },
      p_key: randomUUID(),
      p_expected_version: 1,
    });
    expect(changed.error).toBeNull();
    expect(
      (
        await a.client.rpc('save_holding', {
          p_input: { ...input, id: first.data.id, quantity: '3' },
          p_key: randomUUID(),
          p_expected_version: 1,
        })
      ).error?.message,
    ).toContain('CONFLICT');
    const data = await a.client.rpc('get_kashflow_data');
    expect(data.data.holdings).toHaveLength(1);
    expect(data.data.transactions).toEqual([]);
    const hash = await a.client.rpc('holding_fingerprint', { p_account_id: acc.id });
    expect(hash.data).toBe(fingerprintHoldings(data.data.holdings));
    const deletion = {
      p_id: changed.data.id,
      p_key: randomUUID(),
      p_expected_version: changed.data.version,
    };
    expect((await a.client.rpc('delete_holding', deletion)).error).toBeNull();
    expect((await a.client.rpc('delete_holding', deletion)).error).toBeNull();
    expect((await a.client.from('holdings').select('id')).data).toEqual([]);
  }));
it('다른 사용자 계좌·보유 수정과 잠금을 우회하는 직접 쓰기를 거부한다', async () =>
  withLocalUsers(async ({ a, b }) => {
    const acc = await account(a),
      asset = await register(a);
    const input = {
      accountId: acc.id,
      instrumentId: asset.id,
      quantity: '2',
      averageCost: '100',
      label: null,
    };
    expect(
      (await b.client.rpc('save_holding', { p_input: input, p_key: randomUUID() })).error,
    ).not.toBeNull();
    const own = await a.client.rpc('save_holding', { p_input: input, p_key: randomUUID() });
    expect(own.error).toBeNull();
    expect((await b.client.from('holdings').select('*')).data).toEqual([]);
    const otherAccount = await account(b);
    expect(
      (
        await b.client.rpc('save_holding', {
          p_input: { ...input, id: own.data.id, accountId: otherAccount.id },
          p_key: randomUUID(),
          p_expected_version: own.data.version,
        })
      ).error,
    ).not.toBeNull();
    expect(
      (
        await b.client.rpc('delete_holding', {
          p_id: own.data.id,
          p_key: randomUUID(),
          p_expected_version: own.data.version,
        })
      ).error,
    ).not.toBeNull();
    expect(
      (await a.client.from('holdings').update({ quantity: '100' }).eq('id', own.data.id)).error,
    ).not.toBeNull();
    expect(
      (
        await a.client.rpc('save_entity', {
          p_entity: 'holdings',
          p_input: { ...input, id: own.data.id },
          p_key: randomUUID(),
          p_expected_version: own.data.version,
        })
      ).error,
    ).not.toBeNull();
  }));
it('동일 심볼의 서로 다른 코인 ID와 여러 계좌를 구분한다', async () =>
  withLocalUsers(async ({ a }) => {
    const first = await register(a, 'pay-a', true),
      second = await register(a, 'pay-b', true);
    expect(first.id).not.toBe(second.id);
    const acc = await account(a),
      other = await account(a);
    for (const [accountId, asset] of [
      [acc.id, first],
      [acc.id, second],
      [other.id, first],
    ] as const)
      expect(
        (
          await a.client.rpc('save_holding', {
            p_input: {
              accountId,
              instrumentId: asset.id,
              quantity: '1',
              averageCost: '0',
              label: null,
            },
            p_key: randomUUID(),
          })
        ).error,
      ).toBeNull();
    expect((await a.client.from('holdings').select('id')).data).toHaveLength(3);
  }));
