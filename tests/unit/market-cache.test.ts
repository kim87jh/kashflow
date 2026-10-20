import { beforeEach, it, expect, vi } from 'vitest';
import { getOrLoad, clearMarketCache, marketCacheSize } from '@/modules/market/cache';
const now = new Date('2026-10-20T00:00:00Z');
beforeEach(() => clearMarketCache());
it('종목별 동시 요청을 공유하고 TTL 안에서는 다시 호출하지 않는다', async () => {
  const load = vi.fn().mockResolvedValue({ price: '100' });
  await Promise.all([
    getOrLoad('kr:005930', 60000, load, now),
    getOrLoad('kr:005930', 60000, load, now),
  ]);
  expect(load).toHaveBeenCalledTimes(1);
  await getOrLoad('kr:005930', 60000, load, new Date(+now + 59000));
  expect(load).toHaveBeenCalledTimes(1);
  await getOrLoad('kr:005930', 60000, load, new Date(+now + 60001));
  expect(load).toHaveBeenCalledTimes(2);
});
it('429는 제공처의 재시도 시각 이전에 재호출하지 않는다', async () => {
  const load = vi.fn().mockRejectedValue({
    code: 'rate_limit',
    message: '호출 제한',
    retryAt: new Date(+now + 120000).toISOString(),
  });
  await getOrLoad('limited', 60000, load, now);
  await getOrLoad('limited', 60000, load, new Date(+now + 119000));
  expect(load).toHaveBeenCalledTimes(1);
  await getOrLoad('limited', 60000, load, new Date(+now + 120001));
  expect(load).toHaveBeenCalledTimes(2);
});
it('인증 실패는 같은 설정에서 반복 호출하지 않는다', async () => {
  const load = vi
    .fn()
    .mockRejectedValue({ code: 'auth', message: '연결 설정 확인', retryAt: null });
  await getOrLoad('auth', 60000, load, now);
  await getOrLoad('auth', 60000, load, new Date(+now + 86400000));
  expect(load).toHaveBeenCalledTimes(1);
});
it('갱신 실패 시 이전 값과 오류를 함께 보존하고 원본 오류 비밀값은 내보내지 않는다', async () => {
  const load = vi
    .fn()
    .mockResolvedValueOnce({ price: '100' })
    .mockRejectedValueOnce(new Error('sensitive-unit-token'));
  await getOrLoad('stale', 60000, load, now);
  const result = await getOrLoad('stale', 60000, load, new Date(+now + 61000));
  expect(result).toMatchObject({
    value: { price: '100' },
    error: { code: 'network' },
    stale: true,
  });
  expect(JSON.stringify(result)).not.toContain('sensitive-unit-token');
});
it('LRU는 1000개로 제한하고 최근 사용 항목을 보존한다', async () => {
  const load = vi.fn().mockResolvedValue('100');
  for (let i = 0; i < 1000; i++) await getOrLoad('k' + i, 60000, load, now);
  await getOrLoad('k0', 60000, load, now);
  await getOrLoad('k1000', 60000, load, now);
  expect(marketCacheSize()).toBe(1000);
  await getOrLoad('k0', 60000, load, now);
  expect(load).toHaveBeenCalledTimes(1001);
  await getOrLoad('k1', 60000, load, now);
  expect(load).toHaveBeenCalledTimes(1002);
});
it('동기적으로 던진 오류도 재시도 시각 이후 정상적으로 다시 불러온다', async () => {
  let fail = true;
  const load = vi.fn(() => {
    if (fail)
      throw {
        code: 'rate_limit',
        message: '호출 제한',
        retryAt: new Date(+now + 1000).toISOString(),
      };
    return Promise.resolve('100');
  });
  await getOrLoad('sync', 60000, load, now);
  fail = false;
  expect(await getOrLoad('sync', 60000, load, new Date(+now + 1001))).toMatchObject({
    value: '100',
    error: null,
  });
  expect(load).toHaveBeenCalledTimes(2);
});
