import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { createLedgerSetup, addExpense } from '../support/browser-ledger';
test.setTimeout(60000);
test('같은 사용자의 두 브라우저에서 지출이 동기화된다', async ({ page, browser }) =>
  withLocalUsers(async (users) => {
    await loginAsLocalUser(page, users.a);
    await createLedgerSetup(page);
    const second = await browser.newContext();
    try {
      const other = await second.newPage();
      await loginAsLocalUser(other, users.a);
      await addExpense(page);
      await expect(page.getByTestId('month-expense')).toHaveText('10,000원');
      await expect(other.getByTestId('month-expense')).toHaveText('10,000원', { timeout: 15000 });
    } finally {
      await second.close();
    }
  }));
