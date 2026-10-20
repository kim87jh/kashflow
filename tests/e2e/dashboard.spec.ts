import { test, expect } from '@playwright/test';
import { todayInZone } from '@/modules/ledger/dates';
import { anchoredDate } from '@/modules/schedules/expand';
import { randomUUID } from 'node:crypto';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { createLedgerSetup, addExpense } from '../support/browser-ledger';
test('실제·예정·미결제·상환 내역과 홈 요약 금액이 일치한다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    await loginAsLocalUser(page, a);
    await createLedgerSetup(page);
    await addExpense(page);
    const today = todayInZone(new Date(), 'Asia/Seoul'),
      past = anchoredDate(today, -1, 'month').slice(0, 7),
      next = anchoredDate(today, 1, 'month').slice(0, 7);
    const raw = await a.client.rpc('get_kashflow_data'),
      accountId = raw.data.accounts[0].id,
      categoryId = raw.data.categories[0].id;
    const income = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '급여', kind: 'income', favorite: false, archived: false },
    });
    for (const [date, amount, kind, name] of [
      [today, '50000', 'income', '급여 예정'],
      [today, '30000', 'expense', '이달 결제'],
      [past + '-01', '20000', 'expense', '지난 미결제'],
      [past + '-02', '100000', 'income', '미수령 수입'],
      [next + '-01', '40000', 'expense', '다음 달 결제'],
    ] as const) {
      const saved = await a.client.rpc('save_schedule', {
        p_key: randomUUID(),
        p_schedule: {
          name,
          kind,
          accountId,
          toAccountId: null,
          categoryId: kind === 'income' ? income.data.id : categoryId,
        },
        p_revision: {
          effectiveFrom: date,
          firstOn: date,
          interval: 'once',
          amount,
          status: 'active',
        },
        p_exceptions: [],
      });
      expect(saved.error).toBeNull();
    }
    const loan = await a.client.rpc('save_debt', {
      p_key: randomUUID(),
      p_debt: {
        name: '대출',
        principal: '100000',
        originalPrincipal: null,
        basisOn: today,
        accountId,
        categoryId,
      },
      p_terms: {
        effectiveFrom: today,
        annualRatePct: '12',
        monthlyPayment: '51000',
        payDay: Number(today.slice(8)),
      },
    });
    expect(loan.error).toBeNull();
    await page.goto('/');
    await expect(page.getByTestId('month-expense')).toHaveText('10,000원');
    await expect(page.getByTestId('cash-balance')).toHaveText('90,000원');
    await expect(page.getByTestId('current-month-forecast')).toHaveText('91,000원');
    await expect(page.getByTestId('next-month-expense')).toHaveText('90,500원');
    await expect(page.getByTestId('month-end-cash')).toHaveText('39,000원');
    await expect(page.getByTestId('forecast-details')).toContainText('지난 미결제');
    await expect(page.getByTestId('forecast-details')).toContainText('50,500원');
    const response = await page.request.get('/api/dashboard');
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(result.forecast).toMatchObject({
      currentMonth: { expectedExpenseKrw: '91000' },
      nextMonth: { expectedExpenseKrw: '90500' },
      monthEndCashKrw: '39000',
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: '.superpowers/sdd/kashflow/dashboard-desktop.png',
      fullPage: true,
      animations: 'disabled',
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: '.superpowers/sdd/kashflow/dashboard-mobile.png',
      fullPage: true,
      animations: 'disabled',
    });
  }));
