import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { withLocalUsers, type LocalTestUser } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
async function setup(a: LocalTestUser) {
  const acc = await a.client.rpc('save_investment_account', {
    p_input: { name: '미국 계좌', kind: 'brokerage', archived: false },
    p_key: randomUUID(),
  });
  const asset = await a.client.rpc('register_instrument', {
    p_input: {
      assetClass: 'us_stock',
      exchange: 'NASDAQ',
      code: 'AAPL',
      providerId: 'AAPL',
      name: 'Apple',
      currency: 'USD',
      newsAliases: [],
    },
  });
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
  return { account: acc.data, holding: h.data, instrument: asset.data };
}
function result(s: Awaited<ReturnType<typeof setup>>, complete = true) {
  return {
    holdingVersions: `${s.holding.id}:1`,
    version: 'test',
    valuation: {
      complete,
      totalKrw: complete ? '308000' : null,
      partialKrw: complete ? '308000' : '0',
      missing: complete ? [] : [s.instrument.id],
      rows: [
        {
          holdingId: s.holding.id,
          valueLocal: '220',
          pnlLocal: '20',
          valueKrw: complete ? '308000' : null,
          pnlKrw: complete ? '28000' : null,
        },
      ],
    },
    market: {
      quotes: [
        {
          instrumentId: s.instrument.id,
          price: '110',
          currency: 'USD',
          change: '10',
          changePct: '10',
          changePeriod: 'previous_close',
          provider: 'KIS',
          asOf: null,
          fetchedAt: new Date().toISOString(),
          delayed: null,
        },
      ],
      fx: complete
        ? {
            base: 'USD',
            quote: 'KRW',
            rate: '1400',
            referenceDate: '2026-10-19',
            provider: 'Frankfurter',
            fetchedAt: new Date().toISOString(),
          }
        : null,
      errors: complete ? {} : { fx: { code: 'network', message: '환율 연결 실패', retryAt: null } },
      fetchedAt: new Date().toISOString(),
      nextAllowedAt: null,
    },
    snapshot: { status: complete ? 'saved' : 'incomplete', date: '2026-10-20' },
  };
}
test('새로고침 평가·손익·기준·이력을 표시하고 부분합을 전체합으로 표시하지 않는다', async ({
  page,
}) =>
  withLocalUsers(async ({ a }) => {
    const s = await setup(a);
    let complete = true;
    await page.route('**/api/investments/*/refresh', (route) =>
      route.fulfill({ json: result(s, complete) }),
    );
    await page.route('**/api/investments/*/history', (route) =>
      route.fulfill({
        json: [
          { date: '2026-10-18', totalKrw: '300000' },
          { date: '2026-10-20', totalKrw: '308000' },
        ],
      }),
    );
    await page.route('**/api/news?*', (route) =>
      route.fulfill({
        json: { articles: [], error: { message: '뉴스 연결 설정이 필요합니다.' }, fetchedAt: null },
      }),
    );
    await loginAsLocalUser(page, a);
    await page.goto('/investments');
    await expect(page.getByTestId('portfolio-total')).toContainText('308,000');
    await expect(page.getByTestId('portfolio-pnl')).toContainText('28,000');
    await page.getByText('가격과 변동 기준 보기', { exact: true }).click();
    await expect(page.getByText('전일 종가 대비', { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/2026-10-19.*기준환율/)).toBeVisible();
    await expect(
      page.getByText('기록 없는 날짜는 연결하지 않습니다.', { exact: false }),
    ).toBeVisible();
    complete = false;
    await page.getByRole('button', { name: '시세 새로고침', exact: true }).click();
    await expect(page.getByTestId('portfolio-total')).toContainText('—');
    await expect(page.getByText('환율 연결 실패', { exact: true })).toBeVisible();
    await expect(page.getByText(/확인된 부분 평가액/)).toBeVisible();
  }));
test('자동 갱신은 숨긴 탭에서 멈추고 재표시 후 갱신하며 이전 계좌 응답을 버린다', async ({
  page,
}) =>
  withLocalUsers(async ({ a }) => {
    const s = await setup(a);
    let calls = 0;
    await page.route('**/api/investments/*/refresh', (route) => {
      calls++;
      return route.fulfill({ json: result(s) });
    });
    await page.route('**/api/investments/*/history', (route) => route.fulfill({ json: [] }));
    await loginAsLocalUser(page, a);
    await page.goto('/investments');
    await expect(page.getByTestId('portfolio-total')).toContainText('308,000');
    await page.clock.install();
    await page.getByLabel('60초 자동 갱신').check();
    const before = calls;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.fastForward(121000);
    expect(calls).toBe(before);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => calls).toBeGreaterThan(before);
    const second = await a.client.rpc('save_investment_account', {
      p_input: { name: '빈 계좌', kind: 'brokerage', archived: false },
      p_key: randomUUID(),
    });
    await page.reload();
    await expect(
      page.getByLabel('투자 계좌 선택').locator('option', { hasText: '빈 계좌' }),
    ).toHaveCount(1);
    let release!: () => void;
    const delayed = new Promise<void>((r) => (release = r));
    await page.route(`**/api/investments/${s.account.id}/refresh`, async (route) => {
      await delayed;
      await route.fulfill({ json: result(s) }).catch(() => {});
    });
    await page.getByLabel('투자 계좌 선택').selectOption(s.account.id);
    await page.getByRole('button', { name: '시세 새로고침', exact: true }).click();
    await page.getByLabel('투자 계좌 선택').selectOption(second.data.id);
    release();
    await expect(page.getByTestId('holdings-table')).not.toContainText('Apple');
    await expect(page.getByTestId('portfolio-total')).not.toContainText('308,000');
  }));
test('R5: 이전 가격은 마지막 성공 시각과 갱신 실패를 함께 표시한다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    const s = await setup(a),
      response = result(s);
    response.market.quotes[0] = {
      ...response.market.quotes[0],
      stale: true,
      fetchedAt: '2026-10-19T00:00:00Z',
    } as (typeof response.market.quotes)[0];
    response.market.errors = {
      [s.instrument.id]: { code: 'network', message: '시세 갱신 실패', retryAt: null },
    };
    response.snapshot.status = 'incomplete';
    await page.route('**/api/investments/*/refresh', (route) => route.fulfill({ json: response }));
    await page.route('**/api/investments/*/history', (route) => route.fulfill({ json: [] }));
    await loginAsLocalUser(page, a);
    await page.goto('/investments');
    await expect(page.getByText(/이전 조회값으로 평가하고 있어요/)).toBeVisible();
    await page.getByText('가격과 변동 기준 보기', { exact: true }).click();
    await expect(page.getByText(/이전 가격 · 마지막 성공 조회/)).toBeVisible();
    await expect(page.getByText(/최근 시도/)).toBeVisible();
  }));
