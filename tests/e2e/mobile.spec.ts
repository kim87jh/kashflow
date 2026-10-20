import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { withLocalUsers, type LocalTestUser } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { todayInZone } from '@/modules/ledger/dates';
import { mobileSetup } from '../support/mobile-setup';
test('320px·390px·PC에서 금액과 저장을 확인하고 오프라인 재시도는 한 번만 저장한다', async ({
  page,
  context,
}) =>
  withLocalUsers(async ({ a }) => {
    const s = await mobileSetup(a);
    await a.client.rpc('save_schedule', {
      p_key: randomUUID(),
      p_schedule: {
        name: '다가오는 서비스',
        kind: 'subscription',
        accountId: s.accountId,
        categoryId: s.categoryId,
        toAccountId: null,
      },
      p_revision: {
        effectiveFrom: s.today,
        firstOn: s.today,
        interval: 'month',
        amount: '12345',
        status: 'active',
      },
      p_exceptions: [],
    });
    await loginAsLocalUser(page, a);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      const cell = page
        .getByTestId('forecast-details')
        .getByRole('cell', { name: '12,345원', exact: true })
        .first();
      const bounds = await cell.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await page.getByRole('button', { name: '지출 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '지출 추가' });
    await expect(dialog.getByLabel('금액', { exact: true })).toBeFocused();
    await expect(dialog.getByRole('button', { name: '저장', exact: true })).toBeInViewport();
    await dialog.getByLabel('금액', { exact: true }).fill('12345');
    await dialog.getByRole('button', { name: '식비', exact: true }).click();
    const keys: string[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/entries') && r.method() === 'POST')
        keys.push(r.postDataJSON().meta.key);
    });
    await context.setOffline(true);
    await dialog.getByRole('button', { name: '저장', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByLabel('금액', { exact: true })).toHaveValue('12345');
    await expect(page.getByRole('status').filter({ hasText: '기록을 저장했어요.' })).toHaveCount(0);
    await context.setOffline(false);
    await dialog.getByRole('button', { name: '저장', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect((await a.client.from('transactions').select('id')).data).toHaveLength(1);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(new Set(keys).size).toBe(1);
  }));
test('다른 기기 변경이 열린 입력창의 메모 포커스를 옮기지 않는다', async ({ page }) =>
  withLocalUsers(async ({ a }) => {
    const s = await mobileSetup(a);
    await loginAsLocalUser(page, a);
    await page.getByRole('button', { name: '지출 추가', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '지출 추가' });
    await dialog.getByText('메모 · 거래 종류', { exact: true }).click();
    await dialog.getByRole('textbox', { name: '메모', exact: true }).fill('입력 중');
    await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: {
        id: s.categoryId,
        name: '식비 수정',
        kind: 'expense',
        favorite: true,
        archived: false,
      },
      p_expected_version: 1,
    });
    await expect(dialog.getByRole('button', { name: '식비 수정', exact: true })).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: '메모', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('button', { name: '지출 추가', exact: true })).toBeFocused();
  }));
