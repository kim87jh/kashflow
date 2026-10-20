import { expect, type Page } from '@playwright/test';
import type { LocalTestUser } from './local-users';
export async function loginAsLocalUser(page: Page, user: LocalTestUser) {
  await page.goto('/login');
  await page.getByLabel('이메일').fill(user.email);
  await page.getByLabel('비밀번호').fill(user.password);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
}
