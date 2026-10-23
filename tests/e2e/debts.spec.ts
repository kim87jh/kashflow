import { test, expect } from '@playwright/test';
import { withLocalUsers } from '../support/local-users';
import { loginAsLocalUser } from '../support/browser';
import { createLedgerSetup } from '../support/browser-ledger';
import { anchoredDate } from '@/modules/schedules/expand';
test('지난 회차는 납부로 계산하고 미지불만 남기며 현금 거래는 만들지 않는다', async ({ page }) =>
  withLocalUsers(async (users) => {
    await loginAsLocalUser(page, users.a);
    await createLedgerSetup(page);
    const today = new Date().toISOString().slice(0, 10);
    const basis = anchoredDate(today, -3, 'month');
    await page.getByRole('link', { name: '부채 · 할부', exact: true }).click();
    await page.getByRole('button', { name: '부채 · 할부 추가', exact: true }).click();
    const loan = page.getByRole('dialog', { name: '부채 · 할부 추가' });
    await loan.getByLabel('부채 이름').fill('내 대출');
    await loan.getByLabel('등록 원금').fill('300000');
    await loan.getByLabel('원금 기준일').fill(basis);
    await loan.getByLabel('연 이율 (%)').fill('0');
    await loan.getByLabel('월 납입액').fill('100000');
    await loan.getByLabel('매월 상환일').selectOption(String(Number(basis.slice(8))));
    await expect(loan.getByTestId('debt-progress')).toContainText('회차');
    await loan.getByRole('button', { name: '1회차 지불 완료' }).click();
    await loan.getByRole('button', { name: '저장', exact: true }).click();
    await expect(loan).not.toBeVisible();
    await expect(page.getByText(/미지불로 표시한 회차가 1개/)).toBeVisible();
    expect(
      (await users.a.client.from('transactions').select('id').eq('kind', 'debt_payment')).data,
    ).toHaveLength(0);
    await page.getByRole('button', { name: '부채 삭제', exact: true }).click();
    const remove = page.getByRole('dialog', { name: '부채 삭제' });
    await remove.getByRole('button', { name: '부채 삭제 확정', exact: true }).click();
    await expect(remove).not.toBeVisible();
    await expect(page.getByTestId('debt-outstanding')).toHaveCount(0);
  }));
