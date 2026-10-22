import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { mobileSetup } from '../support/mobile-setup';
import { addExpense } from '../support/browser-ledger';
test('개인 현금흐름 전체: 지출·구독·한도·상환 취소·동기화·투자 연결 상태·로그아웃', async ({
  page,
  browser,
}) =>
  withLocalUsers(async ({ a }) => {
    await mobileSetup(a);
    await loginAsLocalUser(page, a);
    await expect(page.getByTestId('cash-balance')).toHaveText('1,000,000원');
    const otherContext = await browser.newContext(),
      other = await otherContext.newPage();
    try {
      await loginAsLocalUser(other, a);
      await addExpense(page, '10000');
      await expect(other.getByTestId('cash-balance')).toHaveText('990,000원');
      await page.getByRole('link', { name: '구독 · 일정', exact: true }).click();
      await page.getByRole('button', { name: '일정 추가', exact: true }).click();
      const subscription = page.getByRole('dialog', { name: '일정 추가' });
      await subscription.getByLabel('일정 이름').fill('개인 구독');
      await subscription.getByLabel('청구 금액').fill('1000');
      await subscription.getByRole('button', { name: '저장', exact: true }).click();
      await expect(subscription).not.toBeVisible();
      await page.getByRole('button', { name: '결제 확인', exact: true }).first().click();
      const settlement = page.getByRole('dialog', { name: '결제 확인' });
      await settlement.getByRole('button', { name: '결제 완료로 저장', exact: true }).click();
      await expect(settlement).not.toBeVisible();
      await page.getByRole('link', { name: '예산', exact: true }).click();
      await page.getByRole('button', { name: '식비 카테고리 설정' }).click();
      const cap = page.getByRole('dialog', { name: '카테고리 설정' });
      await cap.getByRole('radio', { name: /이번 달부터 매월 반복/ }).check();
      await cap.getByLabel('지출 한도').fill('5000');
      await cap.getByRole('button', { name: '저장', exact: true }).click();
      await expect(cap).not.toBeVisible();
      await expect(page.getByTestId('budget-status')).toContainText('초과 6,000원');
      await page.getByRole('link', { name: '부채 · 할부', exact: true }).click();
      await page.getByRole('button', { name: '부채 · 할부 추가', exact: true }).click();
      const debt = page.getByRole('dialog', { name: '부채 · 할부 추가' });
      await debt.getByLabel('부채 이름').fill('개인 상환');
      await debt.getByLabel('등록 원금').fill('10000');
      await debt.getByLabel('연 이율 (%)').fill('0');
      await debt.getByLabel('월 납입액').fill('5000');
      await debt.getByRole('button', { name: '저장', exact: true }).click();
      await expect(debt).not.toBeVisible();
      await page.getByRole('button', { name: '상환 기록', exact: true }).click();
      const pay = page.getByRole('dialog', { name: '상환 기록' });
      await pay.getByLabel('상환 종류').selectOption('extra');
      await pay.getByLabel('상환 원금').fill('5000');
      await pay.getByRole('button', { name: '상환 저장', exact: true }).click();
      await expect(pay).not.toBeVisible();
      await expect(other.getByTestId('cash-balance')).toHaveText('984,000원');
      await page.getByRole('button', { name: '상환 취소', exact: true }).click();
      const cancel = page.getByRole('dialog', { name: '상환 취소' });
      await cancel.getByRole('button', { name: '상환 취소 확정', exact: true }).click();
      await expect(cancel).not.toBeVisible();
      await expect(other.getByTestId('cash-balance')).toHaveText('989,000원');
      const acc = await a.client.rpc('save_investment_account', {
        p_input: { name: '연결 확인 계좌', kind: 'brokerage', archived: false },
        p_key: randomUUID(),
      });
      expect(acc.error).toBeNull();
      await page.route('**/api/investments/*/refresh', (route) =>
        route.fulfill({
          json: {
            holdingVersions: '',
            valuation: { complete: false, totalKrw: null, partialKrw: '0', missing: [], rows: [] },
            market: {
              quotes: [],
              fx: null,
              errors: {
                config: {
                  code: 'missing_config',
                  message: '제공처 연결 설정이 필요합니다.',
                  retryAt: null,
                },
              },
              fetchedAt: new Date().toISOString(),
              nextAllowedAt: null,
            },
            snapshot: { status: 'incomplete' },
          },
        }),
      );
      await page.getByRole('link', { name: '투자 자산', exact: true }).click();
      await expect(page.getByText('제공처 연결 설정이 필요합니다.', { exact: true })).toBeVisible();
      await page.getByRole('link', { name: '대시보드', exact: true }).click();
      await expect(page.getByTestId('cash-balance')).toHaveText('989,000원');
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: '.superpowers/sdd/kashflow/final-desktop.png',
        fullPage: true,
        animations: 'disabled',
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({
        path: '.superpowers/sdd/kashflow/final-mobile.png',
        fullPage: true,
        animations: 'disabled',
      });
      await page.setViewportSize({ width: 1280, height: 720 });
      await page
        .getByRole('button', { name: '로그아웃', exact: true })
        .filter({ visible: true })
        .click();
      await expect.poll(() => new URL(page.url()).pathname).toBe('/login');
    } finally {
      await otherContext.close();
    }
  }));
