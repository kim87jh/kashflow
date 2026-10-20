# Kashflow 예정 현금흐름 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 실제 거래와 연결되는 예산·구독·상환 일정을 만들고 이번 달·다음 달 전망을 제공한다.

**Architecture:** F1–F3 위에 예산·반복 일정·부채를 독립 도메인으로 추가한다. 공통 `ForecastItem`과 실제 거래를 합쳐 중복 없는 전망을 계산한다.

**Tech Stack:** [전체 계획의 고정 버전](2026-10-20-kashflow-implementation-plan.md#고정-버전과-명령), Supabase RPC, Decimal.js.

**Spec:** [설계](../specs/2026-10-20-kashflow-design.md) §3–6, §10–11.

## Global Constraints

- 남은 한도를 다음 달로 자동 이월하지 않는다.
- 회차의 식별자는 일정의 원래 예정일이다.
- 추가 원금 상환은 정기 회차와 구분한다.
- 과거 실제 상환 기록은 바꾸지 않는다.
- [전체 계획](2026-10-20-kashflow-implementation-plan.md)의 공통 규칙을 적용한다. 선행 조건: F1–F3의 검증 통과.

## Review Focus

- 한도 미설정·0원·정확한 도달·초과는 서로 다른 상태다: P1 `budgets.test.ts`.
- 31일·윤년·연말·일시 중지 후 재개에도 원래 기준일과 과거 거래가 유지된다: P2 `schedules.test.ts`.
- 다음 달 결제를 이번 달에 미리 납부하면 다음 달에 다시 더하지 않는다: P2/P4 회차 통합·전망 테스트.
- 금리 변경·추가 상환·상환 취소 후 실제 잔액과 예상 잔액을 혼동하지 않는다: P3 `debts.test.ts`.
- 이전 달 연체 유출은 한 번만 차감하고 과거 미수령 수입은 현금에 더하지 않는다: P4 `forecast.test.ts`.

## 파일 구조

- 예산: `src/modules/budgets/{types,calculate}.ts`, `src/modules/budgets/server/service.ts`, `src/modules/budgets/ui/budget-panel.tsx`, `src/app/api/budgets/route.ts`.
- 일정: `src/modules/schedules/{types,expand}.ts`, `src/modules/schedules/server/service.ts`, `src/modules/schedules/ui/{schedule-list,schedule-form}.tsx`, `src/app/(app)/subscriptions/page.tsx`, `src/app/api/schedules/route.ts`, `src/app/api/schedules/[id]/route.ts`.
- 부채: `src/modules/debts/{types,project}.ts`, `src/modules/debts/server/service.ts`, `src/modules/debts/ui/debt-page.tsx`, `src/app/(app)/debts/page.tsx`, `src/app/api/debts/route.ts`, `src/app/api/debts/[id]/route.ts`, `src/app/api/debts/[id]/payments/route.ts`.
- 전망: `src/modules/forecast/{types,calculate}.ts`, `src/modules/forecast/server/service.ts`, `src/modules/forecast/ui/dashboard.tsx`, `src/app/api/dashboard/route.ts`.

### Task P1: 카테고리 월 예산

**Files:** 예산 파일 생성; F3의 `ledger-page.tsx` 수정. `supabase/migrations/202610200003_budgets.sql`, `tests/unit/budgets.test.ts`, `tests/integration/budgets.integration.test.ts`, `tests/e2e/budgets.spec.ts` 생성.

**Interfaces:**
- Consumes: F1 `SessionContext`; F2 `Money`, `Month`, `MutationMeta`, `LedgerTotals.categorySpent`.
- Produces: `BudgetSummary={cap:Money|null,spent:Money,remaining:Money|null,over:Money,status:'unset'|'available'|'reached'|'over'}`; `summarizeBudget(cap:Money|null,spent:Money):BudgetSummary`.
- Produces: `setBudget(ctx:SessionContext,input:{categoryId:string,cap:Money|null,effectiveMonth:Month,scope:'month'|'default'},meta:MutationMeta):Promise<void>`; `getBudgets(ctx:SessionContext,month:Month):Promise<Record<string,BudgetSummary>>`. cap=null은 적용 월의 명시적인 한도 미설정이며 기본 한도로 복원하는 동작과 구분한다.
- Produces: `resetMonthlyBudget(ctx:SessionContext,categoryId:string,month:Month,meta:MutationMeta):Promise<void>`는 해당 월 override만 제거하여 유효한 기본 규칙을 다시 사용한다.

- [ ] **Step 1:** 아래 단언과 월별 규칙·override 통합 테스트를 작성한다.
  ```ts
  expect(summarizeBudget(null,'1000')).toMatchObject({status:'unset',remaining:null});
  expect(summarizeBudget('0','0')).toMatchObject({status:'reached',remaining:'0'});
  expect(summarizeBudget('100000','120000')).toMatchObject({remaining:'-20000',over:'20000',status:'over'});
  expect(summarizeBudget('100000','8000').remaining).toBe('92000');
  ```
  기본 10월 한도 100,000원→11월부터 150,000원 변경 시 10월 유지, 11월 직접 한도 200,000원 우선, 다음 달로 잔액 이월 없음, 보관 분류의 과거 내역 유지, 다른 사용자 접근 거부를 검증한다.
- [ ] **Step 2:** `npm run test:unit -- tests/unit/budgets.test.ts`, `npm run test:integration -- tests/integration/budgets.integration.test.ts`로 실패를 확인한다.
- [ ] **Step 3:** 적용 시작 월별 `budget_rules`와 월 override를 만든다. 예산 패널·설정 폼·서버 검증·RLS·version을 구현하고 한도 미설정 수를 함께 표시한다. 수정한 데이터베이스 타입과 Realtime 구독을 갱신한다.
- [ ] **Step 4:** 위 테스트와 `npm run test:e2e -- tests/e2e/budgets.spec.ts`, 타입 검사를 통과한다. E2E는 한도 10,000원·지출 12,000원→초과 2,000원 텍스트와 환불 후 해소를 확인한다.
- [ ] **Step 5:** P1 파일을 검토·스테이징하고 `git commit -m "feat: add category budgets with monthly overrides"`.

### Task P2: 구독·반복·예정 거래와 실제 결제 연결

**Files:** 일정 파일 생성. `src/modules/forecast/types.ts` 생성. F3의 빠른 입력·`/api/entries`와 F2 저장 RPC 수정. `supabase/migrations/202610200004_schedules.sql`, `tests/unit/schedules.test.ts`, `tests/integration/settlements.integration.test.ts`, `tests/e2e/subscriptions.spec.ts`, `tests/support/schedule-fixtures.ts` 생성.

**Interfaces:**
- Produces (`forecast/types.ts`): `ForecastItem={ref:OccurrenceRef,dueOn:LocalDate,kind:TransactionKind|'subscription',amount:Money,direction:'in'|'out'|'neutral',categoryId:string|null,state:'pending'|'paid'|'skipped'}`.
- Produces: `Schedule={id:string,name:string,kind:Exclude<TransactionKind,'debt_payment'>|'subscription',accountId:string,toAccountId:string|null,categoryId:string|null,version:number}`; `ScheduleRevision={effectiveFrom:LocalDate,firstOn:LocalDate,interval:'once'|'month'|'year',amount:Money,status:'active'|'paused'|'cancelled'}`; `ScheduleException={originalOn:LocalDate,overrideOn:LocalDate|null,skip:boolean}`.
- Produces: `expandSchedule(schedule:Schedule,revisions:ScheduleRevision[],exceptions:ScheduleException[],settled:OccurrenceRef[],range:{from:LocalDate,to:LocalDate}):ForecastItem[]`; `monthlyEquivalent(amount:Money,interval:'once'|'month'|'year'):Money|null`.
- Produces: `getScheduledItems(ctx:SessionContext,range:{from:LocalDate,to:LocalDate}):Promise<ForecastItem[]>`; `settleSchedule(ctx:SessionContext,ref:OccurrenceRef,entry:TransactionInput,meta:MutationMeta):Promise<Transaction>`; `saveSchedule(ctx:SessionContext,input:ScheduleInput,meta:MutationMeta):Promise<Schedule>`. `ScheduleInput={schedule:Omit<Schedule,'id'|'version'> & {id?:string},revision:ScheduleRevision,exceptions:ScheduleException[]}`.

- [ ] **Step 1:** `schedule-fixtures.ts`의 `schedule(overrides?:Partial<Schedule>):Schedule`와 위 계약의 직접 입력으로 다음 사례를 테스트한다.
  ```ts
  expect(monthlyEquivalent('120000','year')).toBe('10000');
  // expandSchedule의 월간 기준일 2026-01-31, 기간 02-01~03-31:
  expect(items.map(x=>x.dueOn)).toEqual(['2026-02-28','2026-03-31']);
  // 연간 기준일 2024-02-29, 2027~2028:
  expect(leapItems.map(x=>x.dueOn)).toEqual(['2027-02-28','2028-02-29']);
  ```
  추가 단언: 12월 15일 연간 120,000원은 12월 한 회차, 11월 0원; pause/cancel/revision이 과거 실제 거래를 보존; 회차 실제 날짜를 바꿔도 ref 유지; 두 요청 동시 결제는 거래 1개; 실제액 수정·삭제/연결 해제 시 재등장; 11월 회차를 10월 납부하면 pending 제외; 미래 빠른 입력은 `kind:'scheduled'`이며 현금·실제 지출 불변.
- [ ] **Step 2:** `npm run test:unit -- tests/unit/schedules.test.ts`와 `npm run test:integration -- tests/integration/settlements.integration.test.ts`로 실패를 확인한다.
- [ ] **Step 3:** 원래 anchor에서 각 회차 날짜를 계산하고 현재 달·다음 달·다음 결제일을 생성한다. 연체 표시에는 종료되지 않은 일정의 과거 미결제 회차도 포함한다. revision·exception·결제 ref를 DB에 보존한다. 거래와 회차는 같은 트랜잭션에서 연결하고 중복 제약을 적용한다. `/api/entries`는 미래 날짜를 once 일정으로 변환한다. 조회 목록·일정 폼·완료 확인·실제 거래 연결·인앱 미결제 표시를 구현한다.
- [ ] **Step 4:** 위 테스트, `npm run test:e2e -- tests/e2e/subscriptions.spec.ts`, 타입 검사를 통과한다. 연간 환산액과 실제 청구액을 별도 확인한다.
- [ ] **Step 5:** P2 파일을 검토·스테이징하고 `git commit -m "feat: connect recurring obligations to actual payments"`.

### Task P3: 부채와 실제·예상 상환

**Files:** 부채 파일 생성. 원장 저장·삭제 RPC에 상환 원자성 추가. `supabase/migrations/202610200005_debts.sql`, `tests/unit/debts.test.ts`, `tests/integration/debt-payments.integration.test.ts`, `tests/e2e/debts.spec.ts` 생성.

**Interfaces:**
- Consumes: F2 거래·금액·문맥·요청 키, P2 `ForecastItem`.
- Produces: `Debt={id:string,name:string,principal:Money,originalPrincipal:Money|null,basisOn:LocalDate,accountId:string,categoryId:string,version:number}`; `DebtTerms={effectiveFrom:LocalDate,annualRatePct:string,monthlyPayment:Money,payDay:number}`; `DebtPayment={id:string,transactionId:string,paidOn:LocalDate,principal:Money,interest:Money,fee:Money,kind:'regular'|'extra',scheduledOn:LocalDate|null}`.
- Produces: `DebtInstallment={scheduledOn:LocalDate,principal:Money,interest:Money,total:Money}`; `DebtProjection={outstanding:Money,status:'amortizing'|'paid'|'unpayable'|'beyond_horizon',estimatedEndOn:LocalDate|null,items:ForecastItem[],schedule:DebtInstallment[]}`; `projectDebt(debt:Debt,terms:DebtTerms[],payments:DebtPayment[],asOf:LocalDate):DebtProjection`.
- Produces: `saveDebtPayment(ctx:SessionContext,debtId:string,payment:Omit<DebtPayment,'id'|'transactionId'> & {id?:string},meta:MutationMeta):Promise<DebtPayment>`; `getDebtItems(ctx:SessionContext,asOf:LocalDate):Promise<ForecastItem[]>`.
- Produces: `saveDebt(ctx:SessionContext,input:{debt:Omit<Debt,'id'|'version'> & {id?:string},terms:DebtTerms},meta:MutationMeta):Promise<Debt>`. 변경 시 기존 실제 상환 상세는 유지하고 terms 이력을 추가한다.

- [ ] **Step 1:** 다음 입력·기대값과 원자적 기록 테스트를 작성한다.
  ```ts
  // 원금 100000, 기준일 2026-11-01, 연 12%, 1일 납부, 월 51000, 실제 납부 없음:
  expect(projection.schedule.map(x=>x.total)).toEqual(['51000','50500']);
  expect(projection.estimatedEndOn).toBe('2026-12-01');
  // 같은 원금·금리, 월 1000:
  expect(interestOnly.status).toBe('unpayable');
  expect(interestOnly.estimatedEndOn).toBeNull();
  ```
  추가 단언: 0%·마지막 회차 조정·추가 원금·과거 금리 변경·기준일 이전 상환 제외·상환 취소; 원금+이자+수수료=거래액; 음수·과다 원금 거부; 실제 잔액은 예정 상환으로 감소하지 않음; 연체 회차와 미래 회차의 예상 원금 합은 실제 잔여 원금과 일치. 최대 1,200회차를 초과하면 `beyond_horizon`과 완료일 미정 상태를 반환한다.
- [ ] **Step 2:** `npm run test:unit -- tests/unit/debts.test.ts`, `npm run test:integration -- tests/integration/debt-payments.integration.test.ts`로 실패를 확인한다.
- [ ] **Step 3:** 실제 잔액과 예상표를 별도로 계산한다. 연 이율 입력 12는 12%이며 월 이자는 ROUND_HALF_UP이다. 미납 회차에 예상 원금을 배분한 뒤 나머지 미래 회차를 계산하여 원금 중복 예측을 막는다. 현재 금리 유지·미납금의 이번 달 정리 가정을 표시한다. RPC가 거래·상환 상세·version을 함께 저장/수정/삭제하며 잔액은 유효한 이력에서 다시 계산한다. 부채 CRUD·상환 폼·상환표·진행률 화면을 연결한다.
- [ ] **Step 4:** 위 테스트와 `npm run test:e2e -- tests/e2e/debts.spec.ts`, 타입 검사를 통과한다. 상환 실패 시 현금 또는 원금만 바뀌는 상태가 없어야 한다.
- [ ] **Step 5:** P3 파일을 검토·스테이징하고 `git commit -m "feat: track debt principal and repayment forecasts"`.

### Task P4: 실제·예정 통합 대시보드

**Files:** 전망 계산·서버·홈 UI·API 생성. F1 홈 수정. `tests/unit/forecast.test.ts`, `tests/e2e/dashboard.spec.ts`, `tests/support/forecast-fixtures.ts` 생성.

**Interfaces:**
- Consumes: F2 `Transaction`, `LedgerSnapshot`; P1 `BudgetSummary`; P2/P3 예정 항목.
- Produces: `ForecastInput={today:LocalDate,currentCashKrw:Money,actuals:Transaction[],items:ForecastItem[]}`; `MonthForecast={month:Month,actualExpenseKrw:Money,expectedExpenseKrw:Money}`; `ForecastSummary={currentMonth:MonthForecast,nextMonth:MonthForecast,monthEndCashKrw:Money,overdueOutKrw:Money,items:ForecastItem[]}`; `buildForecast(input:ForecastInput):ForecastSummary`.
- Produces: `getDashboard(ctx:SessionContext,today:LocalDate):Promise<{ledger:LedgerSnapshot,budgets:Record<string,BudgetSummary>,forecast:ForecastSummary}>`.

- [ ] **Step 1:** `forecast-fixtures.ts`에 `forecastCase(overrides?:Partial<ForecastInput>):ForecastInput`를 정의한다. 기본값은 오늘 2026-10-20, 현금 90,000원, 10월 실제 지출 10,000원, 10/25 수입 50,000원, 10/31 지출 30,000원, 9/30 미결제 20,000원, 10/1 미수령 100,000원, 11/1 예정 지출 40,000원이다.
  ```ts
  expect(buildForecast(forecastCase({}))).toMatchObject({
    currentMonth:{actualExpenseKrw:'10000',expectedExpenseKrw:'40000'},
    nextMonth:{expectedExpenseKrw:'40000'},monthEndCashKrw:'90000',overdueOutKrw:'20000'
  });
  ```
  조기 납부 40,000원의 거래를 이번 달에 추가하고 11월 회차를 paid로 바꾸면 11월 예상 0원이다. 연말·서울 월 경계·내부 이체·투자 자금 이동·환불·한도 없는 분류도 단언한다. E2E는 세부 내역 합과 요약 카드 금액 일치를 확인한다.
- [ ] **Step 2:** `npm run test:unit -- tests/unit/forecast.test.ts`, `npm run test:e2e -- tests/e2e/dashboard.spec.ts`로 실패를 확인한다.
- [ ] **Step 3:** ref로 실제 결제와 pending 회차를 상계한다. 현재·다음 달 지출과 월말 현금에 서로 다른 집계 정의를 적용하고 연체는 한 번만 반영한다. 예산 잔액·현금 잔액·실제 지출·예상 금액을 구분한 홈과 출처별 세부 목록·카테고리 차트를 구현한다.
- [ ] **Step 4:** 위 테스트 및 P1–P3의 관련 테스트·타입 검사·빌드를 통과시킨다. 외부 시세 API 없이 이 계획의 전체 흐름을 사용할 수 있어야 한다.
- [ ] **Step 5:** P4 파일을 검토·스테이징하고 `git commit -m "feat: show current and upcoming cash flow"`.
