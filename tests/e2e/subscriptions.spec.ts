import {test,expect} from '@playwright/test';
import {withLocalUsers} from '../support/local-users';
import {loginAsLocalUser} from '../support/browser';
import {createLedgerSetup} from '../support/browser-ledger';
import {todayInZone} from '@/modules/ledger/dates';
import {anchoredDate} from '@/modules/schedules/expand';
test('연간 구독의 환산 비용과 실제 청구·조기 납부를 구분한다',async({page})=>withLocalUsers(async users=>{
 await loginAsLocalUser(page,users.a);await createLedgerSetup(page);await page.getByRole('link',{name:'구독 · 일정',exact:true}).click();
 await page.getByRole('button',{name:'일정 추가',exact:true}).click();const form=page.getByRole('dialog',{name:'일정 추가'});
 await form.getByLabel('일정 이름').fill('연간 서비스');await form.getByLabel('청구 금액').fill('120000');await form.getByLabel('결제 주기').selectOption('year');await form.getByLabel('첫 결제일').fill('2026-12-15');await form.getByRole('button',{name:'저장',exact:true}).click();await expect(form).not.toBeVisible();
 const card=page.getByTestId('schedule-card');await expect(card).toContainText('월 환산 10,000원');await expect(card).toContainText('연 청구 120,000원');
 await page.getByLabel('일정 조회 월').fill('2026-11');await expect(page.getByTestId('scheduled-month-total')).toHaveText('0원');
 await page.getByLabel('일정 조회 월').fill('2026-12');await expect(page.getByTestId('scheduled-month-total')).toHaveText('120,000원');
 await page.getByRole('button',{name:'결제 확인',exact:true}).click();const pay=page.getByRole('dialog',{name:'결제 확인'});await pay.getByRole('button',{name:'결제 완료로 저장',exact:true}).click();await expect(pay).not.toBeVisible();
 await expect(page.getByTestId('scheduled-month-total')).toHaveText('0원');expect((await users.a.client.from('transactions').select('occurrence')).data).toHaveLength(1);
}));
test('회차 날짜 변경·연결 해제·기존 거래 연결은 원래 회차를 유지한다',async({page})=>withLocalUsers(async users=>{
 await loginAsLocalUser(page,users.a);await createLedgerSetup(page);
 const tomorrow=todayInZone(new Date(Date.now()+86400000),'Asia/Seoul'),moved=anchoredDate(tomorrow,1,'month');
 await page.getByRole('button',{name:'지출 추가',exact:true}).click();const quick=page.getByRole('dialog',{name:'지출 추가'});await quick.getByLabel('금액',{exact:true}).fill('10000');await quick.getByRole('button',{name:'식비',exact:true}).click();await quick.getByLabel('날짜',{exact:true}).fill(tomorrow);await quick.getByRole('button',{name:'저장',exact:true}).click();await expect(quick).not.toBeVisible();
 await page.getByRole('link',{name:'구독 · 일정',exact:true}).click();await page.getByRole('button',{name:'회차 변경',exact:true}).click();const change=page.getByRole('dialog',{name:'회차 변경'});await change.getByLabel('변경 결제일').fill(moved);await change.getByRole('button',{name:'저장',exact:true}).click();await expect(change).not.toBeVisible();
 await page.getByLabel('일정 조회 월').fill(moved.slice(0,7));await expect(page.getByTestId('scheduled-month-total')).toHaveText('10,000원');await page.getByRole('button',{name:'결제 확인',exact:true}).click();let pay=page.getByRole('dialog',{name:'결제 확인'});await pay.getByRole('button',{name:'결제 완료로 저장',exact:true}).click();await expect(pay).not.toBeVisible();
 const actual=await users.a.client.from('transactions').select('id,occurrence').single();expect(actual.data?.occurrence.scheduledOn).toBe(tomorrow);
 await page.getByRole('link',{name:'지출 · 예산',exact:true}).click();await page.getByRole('button',{name:'수정',exact:true}).click();const edit=page.getByRole('dialog',{name:'거래 수정'});await edit.getByRole('checkbox',{name:/예정 회차 연결 해제/}).check();await edit.getByRole('button',{name:'저장',exact:true}).click();await expect(edit).not.toBeVisible();
 await page.getByRole('link',{name:'구독 · 일정',exact:true}).click();await page.getByLabel('일정 조회 월').fill(moved.slice(0,7));await expect(page.getByTestId('scheduled-month-total')).toHaveText('10,000원');await page.getByRole('button',{name:'결제 확인',exact:true}).click();pay=page.getByRole('dialog',{name:'결제 확인'});await pay.getByLabel('실제 결제 거래').selectOption(actual.data!.id);await pay.getByRole('button',{name:'결제 완료로 저장',exact:true}).click();await expect(pay).not.toBeVisible();
 expect((await users.a.client.from('transactions').select('id')).data).toHaveLength(1);await expect(page.getByTestId('scheduled-month-total')).toHaveText('0원');
}));
test('미래 빠른 입력은 예정으로 저장하고 실제 현금과 지출을 바꾸지 않는다',async({page})=>withLocalUsers(async users=>{
 await loginAsLocalUser(page,users.a);await createLedgerSetup(page);
 await page.getByRole('button',{name:'지출 추가',exact:true}).click();const dialog=page.getByRole('dialog',{name:'지출 추가'});await dialog.getByLabel('금액',{exact:true}).fill('10000');await dialog.getByRole('button',{name:'식비',exact:true}).click();
 const tomorrow=new Date(Date.now()+86400000);await dialog.getByLabel('날짜',{exact:true}).fill(todayInZone(tomorrow,'Asia/Seoul'));
 await expect(dialog).toContainText('예정 거래');await dialog.getByRole('button',{name:'저장',exact:true}).click();await expect(dialog).not.toBeVisible();
 await expect(page.getByTestId('month-expense')).toHaveText('0원');await expect(page.getByTestId('cash-balance')).toHaveText('100,000원');expect((await users.a.client.from('transactions').select('id')).data).toHaveLength(0);expect((await users.a.client.from('schedules').select('id')).data).toHaveLength(1);
}));
