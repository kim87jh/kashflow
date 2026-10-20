import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { mobileSetup } from '../support/mobile-setup';
import { addExpense } from '../support/browser-ledger';
import { anchoredDate } from '@/modules/schedules/expand';
test('R6: 최근 카테고리를 먼저 보여주고 금액 입력 후 바로 저장한다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    await mobileSetup(a);
    await loginAsLocalUser(page, a);
    await addExpense(page, '10000');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole('button', { name: '지출 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '지출 추가' });
    await expect(dialog.getByRole('button', { name: '식비', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await dialog.getByLabel('금액', { exact: true }).fill('2000');
    await dialog.getByRole('button', { name: '최근 카테고리 식비로 저장', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByTestId('month-expense')).toHaveText('12,000원');
    expect((await a.client.from('transactions').select('id')).data).toHaveLength(2);
  }));
test('R4: 미래 회차 선결제 후 해지해도 원래 조건과 완료 표시가 남는다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    const s = await mobileSetup(a),
      future = anchoredDate(s.today, 1, 'month');
    await loginAsLocalUser(page, a);
    await page.goto('/subscriptions');
    await page.getByRole('button', { name: '일정 추가', exact: true }).click();
    const add = page.getByRole('dialog', { name: '일정 추가' });
    await add.getByLabel('일정 이름').fill('선결제 서비스');
    await add.getByLabel('청구 금액').fill('1000');
    await add.getByLabel('첫 결제일').fill(future);
    await add.getByRole('button', { name: '저장', exact: true }).click();
    await expect(add).not.toBeVisible();
    await page.getByLabel('일정 조회 월').fill(future.slice(0, 7));
    await page.getByRole('button', { name: '결제 확인', exact: true }).click();
    const pay = page.getByRole('dialog', { name: '결제 확인' });
    await pay.getByRole('button', { name: '결제 완료로 저장', exact: true }).click();
    await expect(pay).not.toBeVisible();
    await page.getByRole('button', { name: '일정 수정', exact: true }).click();
    const edit = page.getByRole('dialog', { name: '일정 수정' });
    await edit.getByLabel('청구 금액').fill('2000');
    await edit.getByLabel('일정 상태').selectOption('cancelled');
    await edit.getByRole('button', { name: '저장', exact: true }).click();
    await expect(edit).not.toBeVisible();
    const row = page.locator('.list-row');
    await expect(row).toContainText('결제 완료');
    await expect(row).toContainText('1,000원');
  }));
test('R2: 추가 원금 전액 상환 뒤 남은 이자를 정기 상환으로 기록한다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    const s = await mobileSetup(a),
      basis = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const saved = await a.client.rpc('save_debt', {
      p_key: crypto.randomUUID(),
      p_debt: {
        name: '마지막 이자',
        principal: '100000',
        originalPrincipal: null,
        basisOn: basis,
        accountId: s.accountId,
        categoryId: s.categoryId,
      },
      p_terms: {
        effectiveFrom: basis,
        annualRatePct: '12',
        monthlyPayment: '51000',
        payDay: Math.min(28, Number(s.today.slice(8)) + 5),
      },
    });
    expect(saved.error).toBeNull();
    await loginAsLocalUser(page, a);
    await page.goto('/debts');
    await page.getByRole('button', { name: '상환 기록', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: '상환 기록' });
    await dialog.getByLabel('상환 종류').selectOption('extra');
    await dialog.getByLabel('상환 원금').fill('100000');
    await dialog.getByRole('button', { name: '상환 저장', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByTestId('debt-outstanding')).toHaveText('0원');
    await expect(
      page.getByText('원금은 상환했어요. 남은 이자 납부를 확인해 주세요.', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '상환 기록', exact: true }).click();
    dialog = page.getByRole('dialog', { name: '상환 기록' });
    await expect(dialog.getByLabel('상환 원금')).toHaveValue('0');
    await expect(dialog.getByLabel('실제 이자')).toHaveValue('1000');
    await dialog.getByRole('button', { name: '상환 저장', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(
      (await a.client.from('transactions').select('amount')).data?.map((t) => t.amount).sort(),
    ).toEqual(['1000', '100000']);
  }));
