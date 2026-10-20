import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { createLedgerSetup } from '../support/browser-ledger';
import { addExpense } from '../support/browser-ledger';
import { randomUUID } from 'node:crypto';
import { todayInZone } from '@/modules/ledger/dates';
test('다른 기기에서 새 계좌를 등록하면 열린 입력창에서도 바로 사용할 수 있다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    await loginAsLocalUser(page, a);
    await page.getByRole('button', { name: '지출 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '지출 추가' });
    await expect(dialog.getByLabel('결제 계좌')).toHaveValue('');
    const account = await a.client.rpc('save_entity', {
      p_entity: 'cash_accounts',
      p_key: randomUUID(),
      p_input: {
        name: '다른 기기 계좌',
        kind: 'bank',
        openingBalance: '100000',
        openedOn: todayInZone(new Date(), 'Asia/Seoul'),
        debitLabel: null,
        archived: false,
      },
    });
    expect(account.error).toBeNull();
    const category = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '식비', kind: 'expense', favorite: true, archived: false },
    });
    expect(category.error).toBeNull();
    await dialog.getByRole('button', { name: '식비', exact: true }).click();
    await expect(dialog.getByLabel('결제 계좌')).toHaveValue(account.data.id);
    await dialog.getByLabel('금액', { exact: true }).fill('10000');
    await dialog.getByRole('button', { name: '저장', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByTestId('month-expense')).toHaveText('10,000원');
  }));
test('빠른 지출 입력은 중복 탭에도 한 번 저장되고 실행 취소할 수 있다', async ({ page }) =>
  withLocalUsers(async (users) => {
    await loginAsLocalUser(page, users.a);
    await createLedgerSetup(page);
    await page.getByRole('button', { name: '지출 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '지출 추가' });
    await dialog.getByLabel('금액').fill('10000');
    await dialog.getByRole('button', { name: '식비', exact: true }).click();
    await dialog.getByRole('button', { name: '저장', exact: true }).dblclick();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByTestId('month-expense')).toHaveText('10,000원');
    await expect(page.getByTestId('cash-balance')).toHaveText('90,000원');
    expect((await users.a.client.from('transactions').select('id')).data).toHaveLength(1);
    await page.getByRole('button', { name: '실행 취소', exact: true }).click();
    await expect(page.getByTestId('month-expense')).toHaveText('0원');
  }));
test('모바일에서 필터·환불과 오래된 수정 충돌을 처리한다', async ({ page }) =>
  withLocalUsers(async (users) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginAsLocalUser(page, users.a);
    await createLedgerSetup(page);
    await addExpense(page);
    await page.getByLabel('카테고리 필터').selectOption({ label: '식비' });
    await expect(page.getByRole('cell', { name: '10,000원', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '수정', exact: true }).click();
    const edit = page.getByRole('dialog', { name: '거래 수정' });
    await edit.getByLabel('금액', { exact: true }).fill('30000');
    const { data } = await users.a.client.rpc('get_kashflow_data');
    const row = data.transactions[0];
    const changed = await users.a.client.rpc('save_transaction', {
      p_input: { ...row, amount: '20000' },
      p_key: randomUUID(),
      p_expected_version: row.version,
    });
    expect(changed.error).toBeNull();
    await edit.getByRole('button', { name: '저장', exact: true }).click();
    await expect(edit.getByRole('alert')).toContainText('최신');
    await expect(edit.getByLabel('금액', { exact: true })).toHaveValue('30000');
    await edit.getByRole('button', { name: '취소', exact: true }).click();
    await page.reload();
    await page.getByRole('button', { name: '환불', exact: true }).click();
    const refund = page.getByRole('dialog', { name: '환불 추가' });
    await refund.getByLabel('금액', { exact: true }).fill('2000');
    await refund.getByRole('button', { name: '저장', exact: true }).click();
    await expect(refund).not.toBeVisible();
    await expect(page.getByTestId('month-expense')).toHaveText('18,000원');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }));
test('저장 실패는 성공으로 표시하지 않고 입력을 보존한다', async ({ page }) =>
  withLocalUsers(async (users) => {
    await loginAsLocalUser(page, users.a);
    await createLedgerSetup(page);
    await page.getByRole('button', { name: '지출 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '지출 추가' });
    await dialog.getByLabel('금액').fill('12000');
    await dialog.getByRole('button', { name: '식비', exact: true }).click();
    await page.route('**/api/entries', (route) => route.abort('failed'));
    await dialog.getByRole('button', { name: '저장', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByLabel('금액')).toHaveValue('12000');
    expect((await users.a.client.from('transactions').select('id')).data).toHaveLength(0);
  }));
