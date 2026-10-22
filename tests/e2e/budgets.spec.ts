import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { createLedgerSetup, addExpense } from '../support/browser-ledger';
test('지출 한도 초과와 환불 후 해소를 표시한다', async ({ page }) =>
  withLocalUsers(async (users) => {
    await loginAsLocalUser(page, users.a);
    await createLedgerSetup(page);
    await addExpense(page, '12000');
    await page.getByRole('link', { name: '예산', exact: true }).click();
    await page.getByRole('button', { name: '식비 카테고리 설정' }).click();
    const dialog = page.getByRole('dialog', { name: '카테고리 설정' });
    await dialog.getByRole('radio', { name: /이번 달부터 매월 반복/ }).check();
    await dialog.getByLabel('지출 한도').fill('10000');
    await dialog.getByRole('button', { name: '저장', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByTestId('budget-status')).toContainText('초과 2,000원');
    await page.getByRole('link', { name: '지출', exact: true }).click();
    await page.getByRole('button', { name: '환불', exact: true }).click();
    const refund = page.getByRole('dialog', { name: '환불 추가' });
    await refund.getByLabel('금액', { exact: true }).fill('3000');
    await refund.getByRole('button', { name: '저장', exact: true }).click();
    await page.getByRole('link', { name: '예산', exact: true }).click();
    await expect(page.getByTestId('budget-status')).toContainText('남음 1,000원');
  }));
