import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { mobileSetup } from '../support/mobile-setup';
test('manifest·아이콘·정적 캐시와 오프라인 화면에 개인 데이터가 없다', async ({ page, context }) =>
  withLocalUsers(async ({ a }) => {
    await mobileSetup(a);
    await loginAsLocalUser(page, a);
    const manifest = await page.request.get('/manifest.webmanifest');
    expect(manifest.status()).toBe(200);
    const data = await manifest.json();
    expect(data).toMatchObject({ name: 'Kashflow', start_url: '/', display: 'standalone' });
    expect(data.icons).toHaveLength(3);
    for (const icon of data.icons) expect((await page.request.get(icon.src)).status()).toBe(200);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const workspace = await page.request.get('/api/workspace');
    expect(workspace.headers()['cache-control']).toContain('no-store');
    await page.reload();
    const entries = await page.evaluate(async () => {
      const names = await caches.keys();
      return (
        await Promise.all(
          names.map(async (n) =>
            (await (await caches.open(n)).keys()).map((r) => new URL(r.url).pathname),
          ),
        )
      ).flat();
    });
    expect(entries.length).toBeGreaterThan(0);
    expect(
      entries.every(
        (p) => p.startsWith('/_next/static/') || p.startsWith('/icons/') || p === '/offline.html',
      ),
    ).toBe(true);
    await context.setOffline(true);
    await page.goto('/transactions?offline-check=1');
    await expect(page.getByRole('heading', { name: '인터넷 연결이 필요해요' })).toBeVisible();
    await expect(page.getByText('1,000,000원', { exact: true })).toHaveCount(0);
    await context.setOffline(false);
  }));
test('두 탭 로그아웃·뒤로 가기·다른 사용자 로그인에서 이전 금액을 지운다', async ({
  page,
  context,
}) =>
  withLocalUsers(async ({ a, b }) => {
    await mobileSetup(a);
    await loginAsLocalUser(page, a);
    await expect(page.getByTestId('cash-balance')).toHaveText('1,000,000원');
    const other = await context.newPage();
    await other.goto('/');
    await expect(other.getByTestId('cash-balance')).toHaveText('1,000,000원');
    await page.getByRole('button', { name: '로그아웃', exact: true }).first().click();
    await expect.poll(() => new URL(other.url()).pathname).toBe('/login');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/login');
    await page.goBack();
    await expect(page.getByText('1,000,000원', { exact: true })).toHaveCount(0);
    await page.goto('/');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/login');
    await loginAsLocalUser(page, b);
    await expect(page.getByTestId('cash-balance')).toHaveText('0원');
    await expect(page.getByText('1,000,000원', { exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(
      page.getByRole('button', { name: '로그아웃', exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await other.close();
  }));
