import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { withLocalUsers, type LocalTestUser } from '../support/local-users';
import { getHoldings } from '@/modules/investments/server/holdings';
import { saveValuationSnapshot, getValuationHistory } from '@/modules/investments/server/snapshots';
import { valuePortfolio } from '@/modules/investments/value';
import type { SessionContext } from '@/lib/auth';
import type { MarketRefresh } from '@/modules/market/types';
const ctx = (a: LocalTestUser) =>
  ({ userId: a.id, timezone: 'Asia/Seoul', supabase: a.client }) as SessionContext;
async function setup(a: LocalTestUser) {
  const acc = await a.client.rpc('save_investment_account', {
    p_input: { name: '평가 계좌', kind: 'brokerage', archived: false },
    p_key: randomUUID(),
  });
  expect(acc.error).toBeNull();
  const asset = await a.client.rpc('register_instrument', {
    p_input: {
      assetClass: 'kr_stock',
      exchange: 'KOSPI',
      code: '005930',
      providerId: '005930',
      name: '삼성전자',
      currency: 'KRW',
      newsAliases: [],
    },
  });
  expect(asset.error).toBeNull();
  const h = await a.client.rpc('save_holding', {
    p_input: {
      accountId: acc.data.id,
      instrumentId: asset.data.id,
      quantity: '2',
      averageCost: '100',
    },
    p_key: randomUUID(),
  });
  expect(h.error).toBeNull();
  return { accountId: acc.data.id, holding: h.data, instrumentId: asset.data.id };
}
function market(id: string, price = '110', fetchedAt = new Date().toISOString()): MarketRefresh {
  return {
    quotes: [
      {
        instrumentId: id,
        price,
        currency: 'KRW',
        change: null,
        changePct: null,
        changePeriod: 'previous_close',
        provider: 'test transport',
        asOf: null,
        fetchedAt,
        delayed: null,
      },
    ],
    fx: null,
    errors: {},
    nextAllowedAt: null,
    fetchedAt,
  };
}
async function evaluate(a: LocalTestUser, accountId: string, m: MarketRefresh) {
  const owned = await getHoldings(ctx(a), accountId);
  return { owned, value: valuePortfolio(owned.holdings, owned.instruments, m.quotes, m.fx) };
}
it('완전 평가만 서울 날짜당 한 번 저장하고 타 사용자·직접 조작을 막는다', async () =>
  withLocalUsers(async ({ a, b }) => {
    vi.stubEnv(
      'KASHFLOW_SNAPSHOT_SIGNING_KEY',
      JSON.parse(readFileSync('.cache/local-backend/config.json', 'utf8')).snapshotKey,
    );
    try {
      const s = await setup(a),
        m = market(s.instrumentId),
        { owned, value } = await evaluate(a, s.accountId, m);
      const saved = await saveValuationSnapshot(ctx(a), s.accountId, owned.version, value, m);
      expect(saved.status).toBe('saved');
      expect((await getValuationHistory(ctx(a), s.accountId))[0]).toMatchObject({
        totalKrw: '220',
        date: saved.date,
      });
      expect(await saveValuationSnapshot(ctx(a), s.accountId, owned.version, value, m)).toEqual(
        saved,
      );
      expect((await a.client.from('valuation_snapshots').select('*')).data).toHaveLength(1);
      expect((await b.client.from('valuation_snapshots').select('*')).data).toEqual([]);
      await expect(getValuationHistory(ctx(b), s.accountId)).rejects.toMatchObject({ status: 404 });
      expect(
        (
          await a.client.rpc('save_valuation_snapshot', {
            p_payload: JSON.stringify({ owner: a.id, totalKrw: '999999' }),
            p_signature: '00',
          })
        ).error,
      ).not.toBeNull();
      expect(
        (await a.client.from('valuation_snapshots').update({ totalKrw: '999999' })).error,
      ).not.toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  }));
it('부분 시세·만료 캐시 오류·오래된 시장 응답은 기존 기록을 덮어쓰지 않는다', async () =>
  withLocalUsers(async ({ a }) => {
    vi.stubEnv(
      'KASHFLOW_SNAPSHOT_SIGNING_KEY',
      JSON.parse(readFileSync('.cache/local-backend/config.json', 'utf8')).snapshotKey,
    );
    try {
      const s = await setup(a),
        m = market(s.instrumentId),
        { owned, value } = await evaluate(a, s.accountId, m);
      const absent = { ...m, quotes: [] };
      expect(
        (
          await saveValuationSnapshot(
            ctx(a),
            s.accountId,
            owned.version,
            valuePortfolio(owned.holdings, owned.instruments, [], null),
            absent,
          )
        ).status,
      ).toBe('incomplete');
      expect((await a.client.from('valuation_snapshots').select('*')).data).toHaveLength(0);
      expect(
        (await saveValuationSnapshot(ctx(a), s.accountId, owned.version, value, m)).status,
      ).toBe('saved');
      const broken = {
        ...m,
        errors: { [s.instrumentId]: { code: 'network' as const, message: '실패', retryAt: null } },
      };
      expect(
        (
          await saveValuationSnapshot(
            ctx(a),
            s.accountId,
            owned.version,
            { ...value, totalKrw: '1' },
            broken,
          )
        ).status,
      ).toBe('incomplete');
      const old = market(s.instrumentId, '1', new Date(Date.now() - 1000).toISOString());
      expect(
        (
          await saveValuationSnapshot(
            ctx(a),
            s.accountId,
            owned.version,
            valuePortfolio(owned.holdings, owned.instruments, old.quotes, null),
            old,
          )
        ).status,
      ).toBe('conflict');
      expect((await getValuationHistory(ctx(a), s.accountId))[0].totalKrw).toBe('220');
    } finally {
      vi.unstubAllEnvs();
    }
  }));
it('요청 중 보유 변경 또는 새 보유 추가는 fingerprint 충돌로 기록을 보존한다', async () =>
  withLocalUsers(async ({ a }) => {
    vi.stubEnv(
      'KASHFLOW_SNAPSHOT_SIGNING_KEY',
      JSON.parse(readFileSync('.cache/local-backend/config.json', 'utf8')).snapshotKey,
    );
    try {
      const s = await setup(a),
        m = market(s.instrumentId),
        { owned, value } = await evaluate(a, s.accountId, m);
      expect(
        (
          await a.client.rpc('save_holding', {
            p_input: {
              id: s.holding.id,
              accountId: s.accountId,
              instrumentId: s.instrumentId,
              quantity: '3',
              averageCost: '100',
            },
            p_key: randomUUID(),
            p_expected_version: 1,
          })
        ).error,
      ).toBeNull();
      expect(
        (await saveValuationSnapshot(ctx(a), s.accountId, owned.version, value, m)).status,
      ).toBe('conflict');
      const fresh = await evaluate(a, s.accountId, m),
        coin = await a.client.rpc('register_instrument', {
          p_input: {
            assetClass: 'crypto',
            exchange: 'COINGECKO',
            code: 'BTC',
            providerId: 'bitcoin',
            name: 'Bitcoin',
            currency: 'KRW',
            newsAliases: [],
          },
        });
      expect(
        (
          await a.client.rpc('save_holding', {
            p_input: {
              accountId: s.accountId,
              instrumentId: coin.data.id,
              quantity: '1',
              averageCost: '100',
            },
            p_key: randomUUID(),
          })
        ).error,
      ).toBeNull();
      expect(
        (await saveValuationSnapshot(ctx(a), s.accountId, fresh.owned.version, fresh.value, m))
          .status,
      ).toBe('conflict');
      expect((await a.client.from('valuation_snapshots').select('*')).data).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  }));
