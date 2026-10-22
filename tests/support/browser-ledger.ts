import { expect, type Page } from '@playwright/test';
export async function createLedgerSetup(page: Page) {
  await page.goto('/transactions');
  await page.getByRole('button', { name: '계좌 추가', exact: true }).click();
  const account = page.getByRole('dialog', { name: '계좌 추가' });
  await account.getByLabel('계좌 이름').fill('생활비');
  await account.getByLabel('시작 잔액').fill('100000');
  await account.getByRole('button', { name: '저장', exact: true }).click();
  await expect(account).not.toBeVisible();
  await page.getByRole('button', { name: '지출 카테고리 추가', exact: true }).click();
  const category = page.getByRole('dialog', { name: '지출 카테고리 추가' });
  await category.getByLabel('카테고리 이름').fill('식비');
  await category.getByRole('button', { name: '저장', exact: true }).click();
  await expect(category).not.toBeVisible();
}
export async function addExpense(page: Page, amount = '10000') {
  await page.getByRole('button', { name: '지출 추가', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '지출 추가' });
  await dialog.getByLabel('금액').fill(amount);
  await dialog.getByRole('button', { name: '식비', exact: true }).click();
  await dialog.getByRole('button', { name: '저장', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}
