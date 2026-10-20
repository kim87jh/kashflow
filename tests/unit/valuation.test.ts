import { it, expect } from 'vitest';
import { valuePortfolio } from '@/modules/investments/value';
import { holdingSchema } from '@/modules/investments/schema';
import { instrument, holding, quote, fx } from '../support/investment-fixtures';
it('현지 손익과 현재 환율의 평가액을 구분한다', () => {
  const result = valuePortfolio([holding()], [instrument()], [quote()], fx);
  expect(result).toMatchObject({ complete: true, totalKrw: '308000', missing: [] });
  expect(result.rows[0]).toMatchObject({ valueLocal: '220', pnlLocal: '20', pnlKrw: '28000' });
});
it('환율이 없으면 현지 값은 유지하고 전체 합계를 만들지 않는다', () => {
  const result = valuePortfolio([holding()], [instrument()], [quote()], null);
  expect(result).toMatchObject({ complete: false, totalKrw: null, partialKrw: '0' });
  expect(result.rows[0]).toMatchObject({
    valueLocal: '220',
    pnlLocal: '20',
    valueKrw: null,
    pnlKrw: null,
  });
});
it('누락 시세는 조용히 0원이 되지 않으며 계산 가능한 부분합을 보존한다', () => {
  const kr = instrument({
    id: '00000000-0000-4000-8000-000000000011',
    assetClass: 'kr_stock',
    exchange: 'KOSPI',
    code: '005930',
    providerId: '005930',
    currency: 'KRW',
  });
  const result = valuePortfolio(
    [holding(), holding({ id: '00000000-0000-4000-8000-000000000012', instrumentId: kr.id })],
    [instrument(), kr],
    [quote({ instrumentId: kr.id, price: '100', currency: 'KRW' })],
    fx,
  );
  expect(result).toMatchObject({
    complete: false,
    totalKrw: null,
    partialKrw: '200',
    missing: [instrument().id],
  });
});
it('소수점 18자리 수량과 미세한 현지 평가액을 유지한다', () => {
  const result = valuePortfolio(
    [holding({ quantity: '0.000000000000000001', averageCost: '0' })],
    [
      instrument({
        assetClass: 'kr_stock',
        exchange: 'KOSPI',
        code: '005930',
        providerId: '005930',
        currency: 'KRW',
      }),
    ],
    [quote({ price: '1000000000000', currency: 'KRW' })],
    null,
  );
  expect(result).toMatchObject({ complete: true, totalKrw: '0' });
  expect(result.rows[0].valueLocal).toBe('0.000001');
});
it('여러 계좌를 합산할 때 중간 원화 반올림을 하지 않는다', () => {
  const positions = [
    holding({ quantity: '0.6', averageCost: '0' }),
    holding({
      id: '00000000-0000-4000-8000-000000000012',
      accountId: '00000000-0000-4000-8000-000000000013',
      quantity: '0.6',
      averageCost: '0',
    }),
  ];
  expect(
    valuePortfolio(
      positions,
      [
        instrument({
          assetClass: 'kr_stock',
          exchange: 'KOSPI',
          code: '005930',
          providerId: '005930',
          currency: 'KRW',
        }),
      ],
      [quote({ price: '1', currency: 'KRW' })],
      null,
    ).totalKrw,
  ).toBe('1');
});
it('보유량 0은 시세 없이도 알려진 0원이며 빈 포트폴리오도 0원이다', () => {
  expect(valuePortfolio([holding({ quantity: '0' })], [instrument()], [], null)).toMatchObject({
    complete: true,
    totalKrw: '0',
    missing: [],
  });
  expect(valuePortfolio([], [], [], null).totalKrw).toBe('0');
});
it('통화가 다른 시세와 유효하지 않은 환율은 누락으로 처리한다', () => {
  expect(
    valuePortfolio([holding()], [instrument()], [quote({ currency: 'KRW' })], fx).complete,
  ).toBe(false);
  expect(
    valuePortfolio([holding()], [instrument()], [quote()], { ...fx, rate: '0' }).complete,
  ).toBe(false);
});
it('최대 38자리 입력의 곱과 작은 손익을 잃지 않는다', () => {
  const quantity = '99999999999999999999.999999999999999999',
    price = '99999999999999999999999999.999999999999';
  const result = valuePortfolio(
    [holding({ quantity, averageCost: '99999999999999999999999999.999999999998' })],
    [
      instrument({
        assetClass: 'kr_stock',
        exchange: 'KOSPI',
        code: '005930',
        providerId: '005930',
        currency: 'KRW',
      }),
    ],
    [quote({ price, currency: 'KRW' })],
    null,
  );
  const n = (10n ** 38n - 1n) ** 2n,
    raw = n.toString(),
    expected = raw.slice(0, -30) + '.' + raw.slice(-30);
  expect(result.rows[0].valueLocal).toBe(expected);
  expect(result.rows[0].pnlLocal).toBe('99999999.999999999999999999999999999999');
});
it('음수·정밀도 초과·지수 표기 입력을 거부한다', () => {
  for (const quantity of ['-1', 'NaN', '1e3', '0.0000000000000000001'])
    expect(holdingSchema.safeParse({ ...holding(), quantity }).success).toBe(false);
  for (const averageCost of ['-1', '0.0000000000001', 'Infinity'])
    expect(holdingSchema.safeParse({ ...holding(), averageCost }).success).toBe(false);
  expect(
    holdingSchema.safeParse({
      ...holding(),
      quantity: '0.000000000000000001',
      averageCost: '0.000000000001',
    }).success,
  ).toBe(true);
});
