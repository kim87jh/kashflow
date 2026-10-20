import {test,expect} from '@playwright/test';
import {withLocalUsers} from '../support/local-users';
import {loginAsLocalUser} from '../support/browser';
import {createLedgerSetup} from '../support/browser-ledger';
test('실제 상환·과다 상환 거절·취소는 현금과 원금을 함께 반영한다',async({page})=>withLocalUsers(async users=>{
 await loginAsLocalUser(page,users.a);await createLedgerSetup(page);await page.getByRole('link',{name:'부채 관리',exact:true}).click();
 await page.getByRole('button',{name:'부채 추가',exact:true}).click();const loan=page.getByRole('dialog',{name:'부채 추가'});await loan.getByLabel('부채 이름').fill('내 대출');await loan.getByLabel('등록 원금').fill('100000');await loan.getByLabel('연 이율 (%)').fill('12');await loan.getByLabel('월 납입액').fill('51000');await loan.getByRole('button',{name:'저장',exact:true}).click();await expect(loan).not.toBeVisible();
 await expect(page.getByTestId('debt-outstanding')).toHaveText('100,000원');
 await page.getByRole('button',{name:'상환 기록',exact:true}).click();let pay=page.getByRole('dialog',{name:'상환 기록'});await pay.getByLabel('상환 종류').selectOption('extra');await pay.getByLabel('상환 원금').fill('100001');await pay.getByRole('button',{name:'상환 저장',exact:true}).click();await expect(pay.getByRole('alert')).toBeVisible();await expect(pay.getByLabel('상환 원금')).toHaveValue('100001');
 expect((await users.a.client.from('transactions').select('id')).data).toHaveLength(0);
 await pay.getByLabel('상환 원금').fill('20000');await pay.getByRole('button',{name:'상환 저장',exact:true}).click();await expect(pay).not.toBeVisible();await expect(page.getByTestId('debt-outstanding')).toHaveText('80,000원');
 await page.getByRole('link',{name:'지출 · 예산',exact:true}).click();await expect(page.getByTestId('cash-balance')).toHaveText('80,000원');await expect(page.getByTestId('month-expense')).toHaveText('20,000원');
 await page.getByRole('link',{name:'부채 관리',exact:true}).click();await page.getByRole('button',{name:'상환 취소',exact:true}).click();const cancel=page.getByRole('dialog',{name:'상환 취소'});await cancel.getByRole('button',{name:'상환 취소 확정',exact:true}).click();await expect(cancel).not.toBeVisible();await expect(page.getByTestId('debt-outstanding')).toHaveText('100,000원');
 await page.getByRole('link',{name:'지출 · 예산',exact:true}).click();await expect(page.getByTestId('cash-balance')).toHaveText('100,000원');
 await page.getByRole('link',{name:'부채 관리',exact:true}).click();await page.getByRole('button',{name:'부채 삭제',exact:true}).click();const remove=page.getByRole('dialog',{name:'부채 삭제'});await remove.getByRole('button',{name:'부채 삭제 확정',exact:true}).click();await expect(remove).not.toBeVisible();await expect(page.getByTestId('debt-outstanding')).toHaveCount(0);
}));
