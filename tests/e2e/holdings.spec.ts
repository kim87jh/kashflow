import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
test('국내·미국 주식과 코인을 직접 등록하고 연결 전에는 가격을 만들지 않는다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    await page.route('**/api/investments/*/refresh', async (route) => {
      const rows = (await a.client.from('holdings').select('id,version,instrumentId')).data ?? [];
      await route.fulfill({
        json: {
          holdingVersions: rows
            .map((h) => `${h.id}:${h.version}`)
            .sort()
            .join(','),
          valuation: {
            complete: rows.length === 0,
            totalKrw: rows.length ? null : '0',
            partialKrw: '0',
            missing: rows.map((h) => h.instrumentId),
            rows: [],
          },
          market: {
            quotes: [],
            fx: null,
            errors: {
              config: {
                code: 'missing_config',
                message: '제공처 연결 설정이 필요합니다.',
                retryAt: null,
              },
            },
            nextAllowedAt: null,
            fetchedAt: new Date().toISOString(),
          },
          snapshot: { status: 'incomplete' },
        },
      });
    });
    await page.route('**/api/news?*', (route) =>
      route.fulfill({
        json: { articles: [], error: { message: '뉴스 연결 설정이 필요합니다.' }, fetchedAt: null },
      }),
    );
    await loginAsLocalUser(page, a);
    await page.getByRole('link', { name: '투자 자산', exact: true }).click();
    await page.getByRole('button', { name: '투자 계좌 추가', exact: true }).click();
    const account = page.getByRole('dialog', { name: '투자 계좌 추가' });
    await account.getByLabel('계좌 이름').fill('나의 투자');
    await account.getByRole('button', { name: '저장', exact: true }).click();
    await expect(account).not.toBeVisible();
    for (const [assetClass, code, name, providerId] of [
      ['kr_stock', '005930', '삼성전자', '005930'],
      ['us_stock', 'AAPL', 'Apple', 'AAPL'],
      ['crypto', 'BTC', '비트코인', 'bitcoin'],
    ] as const) {
      await page.getByRole('button', { name: '보유 추가', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '보유 추가' });
      await dialog.getByLabel('자산 종류').selectOption(assetClass);
      await dialog.getByLabel('종목 코드', { exact: true }).fill(code);
      await dialog.getByLabel('표시 이름').fill(name);
      if (assetClass === 'crypto') await dialog.getByLabel('CoinGecko ID').fill(providerId);
      await dialog.getByLabel('보유 수량').fill('0.000000000000000001');
      await dialog.getByLabel(/평균 매수가/).fill('100');
      await dialog.getByRole('button', { name: '저장', exact: true }).click();
      await expect(dialog).not.toBeVisible();
    }
    await expect(page.getByTestId('holdings-table')).toContainText('삼성전자');
    await expect(page.getByTestId('holdings-table')).toContainText('Apple');
    await expect(page.getByTestId('holdings-table')).toContainText('비트코인');
    await expect(page.getByText('시세 연결이 필요해요.', { exact: true })).toBeVisible();
    expect((await a.client.from('transactions').select('id')).data).toEqual([]);
    const owned = await a.client.from('holdings').select('quantity');
    expect(owned.data).toHaveLength(3);
    expect(owned.data?.every((h) => h.quantity === '0.000000000000000001')).toBe(true);
  }));
