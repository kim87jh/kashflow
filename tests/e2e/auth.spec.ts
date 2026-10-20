import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
test('로그인하지 않은 사용자는 지출 화면 대신 로그인을 본다', async ({ page }) => {
  await page.goto('/transactions');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: '다시 만나 반가워요' })).toBeVisible();
});
test('로그인하면 새로고침 뒤에도 개인 세션이 유지된다', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible();
  await withLocalUsers(async (users) => {
    await loginAsLocalUser(page, users.a);
    await expect(page.getByRole('navigation')).toContainText('Kashflow');
    await page.reload();
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible();
  });
});
test('자바스크립트 없이 제출해도 비밀번호를 URL에 넣지 않는다', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    await withLocalUsers(async (users) => {
      const page = await context.newPage();
      await page.goto('/login');
      await page.getByLabel('이메일').fill(users.a.email);
      await page.getByLabel('비밀번호').fill(users.a.password);
      await page.getByRole('button', { name: '로그인', exact: true }).click();
      expect(new URL(page.url()).searchParams.has('password')).toBe(false);
      await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    });
  } finally {
    await context.close();
  }
});
