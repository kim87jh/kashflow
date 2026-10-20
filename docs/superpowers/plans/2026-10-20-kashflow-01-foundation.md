# Kashflow 현금흐름 기반 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 로그인한 개인 사용자가 계좌·거래를 기록하고 실제 현금과 월 지출을 두 기기에서 확인한다.

**Architecture:** Next.js의 사용자 세션으로 Supabase RLS와 원장 RPC를 호출한다. 도메인 계산과 서버 저장을 분리하고 모바일 입력·Realtime 갱신은 같은 원장을 사용한다.

**Tech Stack:** [전체 계획의 고정 버전·명령](2026-10-20-kashflow-implementation-plan.md#고정-버전과-명령).

**Spec:** [설계](../specs/2026-10-20-kashflow-design.md) §2–6, §8–10.

## Global Constraints

- 본인 계정으로 사용하며 PC와 모바일에서 같은 데이터를 동기화한다.
- 원화 거래는 정수 원으로 저장한다.
- 사용자 데이터는 PostgreSQL RLS로 본인 소유 행만 읽고 쓸 수 있게 한다.
- 앱 이름은 **Kashflow**다.
- [전체 계획](2026-10-20-kashflow-implementation-plan.md)의 Global Constraints와 공통 구현 결정을 모두 적용한다.

## Review Focus

- 빈 문자열·음수 거래·NaN·Infinity·bigint 범위 초과는 422이며 입력은 유지한다: F2 입력 테스트.
- 다른 사용자 계좌·분류를 연결한 요청은 거부한다: F2 소유권 통합 테스트.
- 응답 유실 후 같은 요청은 거래 하나만 남고, 같은 키의 다른 내용은 409다: F2 재전송 테스트.
- 시작 잔액보다 오래된 거래는 월 통계에만 반영한다: F2 계산 테스트.
- UTC 날짜가 달라도 서울 날짜의 월에 속하며 이전 버전 수정은 409다: F2 날짜·F3 충돌 테스트.

## 파일 구조

- 앱·세션: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/login/page.tsx`, `src/app/(app)/layout.tsx`, `src/app/(app)/page.tsx`, `src/proxy.ts`, `src/lib/auth.ts`, `src/lib/errors.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/browser.ts`, `src/lib/supabase/database.types.ts`.
- 원장: `src/modules/ledger/{types,money,dates,calculate,schema}.ts`, `src/modules/ledger/server/service.ts`, `src/app/api/{accounts,categories,entries}/route.ts`, `src/app/api/entries/[id]/route.ts`.
- 화면: `src/components/app-shell.tsx`, `src/modules/ledger/ui/{ledger-page,quick-expense-dialog,account-form,category-form}.tsx`, `src/modules/ledger/ui/use-ledger.ts`, `src/lib/supabase/subscribe.ts`, `src/app/(app)/transactions/page.tsx`.
- 실행·테스트: `package.json`, `package-lock.json`, `.nvmrc`, `.gitignore`, `.env.example`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `vitest.integration.config.ts`, `playwright.config.ts`, `supabase/config.toml`, `scripts/dev-local.mjs`, `README.md`, `tests/support/{setup,local-users,browser,ledger-fixtures}.ts`.

### Task F1: 로컬 인증과 실행 가능한 앱

**Files:** 위 앱·세션·실행 파일 생성. `supabase/migrations/202610200001_identity.sql`, `tests/integration/auth.integration.test.ts`, `tests/e2e/auth.spec.ts` 생성.

**Interfaces:**
- Produces: `SessionContext = {userId: string; timezone: string; supabase: SupabaseClient<Database>}`; `getSessionContext(): Promise<SessionContext | null>`; `requireSessionContext(): Promise<SessionContext>` (`src/lib/auth.ts`).
- Produces: `DomainError(code: string, message: string, status: number)`; `errorResponse(error: unknown): Response` (`src/lib/errors.ts`).
- Produces: `LocalTestUser={id:string,email:string,password:string,client:SupabaseClient<Database>}`; `LocalUsers={a:LocalTestUser,b:LocalTestUser}`; `withLocalUsers(run:(users:LocalUsers)=>Promise<void>):Promise<void>` (`tests/support/local-users.ts`). 로컬 전용 관리 클라이언트로 테스트 사용자를 생성하고 finally에서 생성한 자료만 정리한다.
- Produces: `loginAsLocalUser(page:Page,user:LocalTestUser):Promise<void>` (`tests/support/browser.ts`). Page는 Playwright 타입이며 암호는 테스트 중에만 생성·보유한다.

- [x] **Step 1:** 전체 계획의 버전·스크립트로 최소 검증 하네스를 만든다. `strict` TypeScript, `@/` 경로, Node 환경 Vitest를 설정하고 `tests/support/setup.ts`에서 `vi.mock('server-only',()=>({}))`를 적용한다. 고정 의존성 설치 후 `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright npm exec -- playwright install chromium`으로 테스트 브라우저를 준비한다. Playwright는 개발 서버를 띄우며 M2에서 운영 서버 모드를 추가한다. Supabase는 공개 가입을 끄고 profiles의 사용자별 RLS를 설정한다. 로컬 DB 시작은 새 설치이며 기존 데이터가 있으면 `db reset` 대신 migration up을 사용한다.
- [x] **Step 2:** 인증 통합 테스트와 아래 브라우저 단언을 작성한다. 계정은 로컬 전용 헬퍼로 생성하고 생성한 사용자만 정리한다. 외부 Supabase URL에서는 이 헬퍼의 실행을 거부한다.
  ```ts
  await page.goto('/transactions');
  await expect(page).toHaveURL(/\/login/);
  await loginAsLocalUser(page, users.a);
  await expect(page.getByRole('navigation')).toContainText('Kashflow');
  await page.reload();
  await expect(page).not.toHaveURL(/\/login/);
  ```
- [x] **Step 3:** `npm run test:integration -- tests/integration/auth.integration.test.ts`와 `npm run test:e2e -- tests/e2e/auth.spec.ts`를 실행해 인증 동작에 대한 실패를 확인한다. 하네스 누락·서버 미기동을 제품 실패 대신 사용하지 않는다.
- [x] **Step 4:** 로그인·로그아웃·세션 갱신·보호 레이아웃·기본 AppShell을 구현한다. 페이지 레이아웃은 세션이 없으면 `/login`으로 redirect하고 API는 401을 반환한다. auth.users 생성 시 profile을 한국어·Asia/Seoul·KRW 기본값으로 만든다. `dev-local.mjs`는 Supabase 상태 JSON을 메모리에서 읽어 공개 URL/키의 누락 항목만 무시된 `.env.local`에 추가하고, 기존 값은 보존하며 비밀값을 출력하지 않는다. README에 로컬 시작과 Studio의 최초 사용자 생성을 기록한다.
- [x] **Step 5:** 위 두 테스트와 `npm run typecheck`, `npm run build`가 성공해야 한다. `npm run dev:local`을 실제 실행해 로그인 페이지의 기능 요청과 사용자 로그인·재접속을 확인한다.
- [x] **Step 6:** F1 파일만 스테이징하고 `git diff --cached --check` 후 `git commit -m "feat: establish authenticated Kashflow application"`.

### Task F2: 원장 계산과 원자적 거래 저장

**Files:** 원장 도메인·서버·API 파일 생성. `supabase/migrations/202610200002_ledger.sql`, `tests/unit/ledger.test.ts`, `tests/unit/ledger-input.test.ts`, `tests/integration/ledger.integration.test.ts`, `tests/support/ledger-fixtures.ts` 생성.

**Interfaces:**
- Consumes: F1의 `SessionContext`, `DomainError`.
- Produces (`types.ts`): `Money`, `LocalDate`, `Month`는 검증된 문자열. `OccurrenceRef = {source:'schedule'|'debt'; sourceId:string; scheduledOn:LocalDate}`. `TransactionKind = 'income'|'expense'|'refund'|'transfer'|'debt_payment'|'investment_in'|'investment_out'`.
- Produces: `CashAccount={id:string,name:string,kind:'cash'|'bank',openingBalance:Money,openedOn:LocalDate,debitLabel:string|null,archived:boolean,version:number}`; `Category={id:string,name:string,kind:'income'|'expense',favorite:boolean,archived:boolean,version:number}`; `Transaction={id:string,kind:TransactionKind,amount:Money,occurredOn:LocalDate,accountId:string,toAccountId:string|null,categoryId:string|null,memo:string|null,refundOfId:string|null,refundReason:string|null,occurrence:OccurrenceRef|null,version:number}`.
- Produces: `LedgerTotals={cashKrw:Money,incomeKrw:Money,expenseKrw:Money,categorySpent:Record<string,Money>}`; `LedgerSnapshot={accounts:CashAccount[],categories:Category[],transactions:Transaction[],totals:LedgerTotals}`; `calculateLedger(accounts:CashAccount[],transactions:Transaction[],today:LocalDate,month:Month):LedgerTotals`.
- Produces: `TransactionInput=Omit<Transaction,'id'|'version'> & {id?:string}`; `MutationMeta={key:string,expectedVersion?:number}`; `saveTransaction(ctx:SessionContext,input:TransactionInput,meta:MutationMeta):Promise<Transaction>`; `deleteTransaction(ctx:SessionContext,id:string,meta:MutationMeta):Promise<void>`; `getLedger(ctx:SessionContext,month:Month):Promise<LedgerSnapshot>`.
- Produces: `CashAccountInput=Omit<CashAccount,'id'|'version'> & {id?:string}`; `CategoryInput=Omit<Category,'id'|'version'> & {id?:string}`; `saveCashAccount(ctx:SessionContext,input:CashAccountInput,meta:MutationMeta):Promise<CashAccount>`; `saveCategory(ctx:SessionContext,input:CategoryInput,meta:MutationMeta):Promise<Category>`. 수정·삭제·보관에는 현재 expectedVersion을 필수로 전달한다.
- Produces: `todayInZone(now:Date,zone:string):LocalDate` (`dates.ts`); `SavedEntry={kind:'actual',transaction:Transaction}|{kind:'scheduled',scheduleId:string}`. API `/api/entries` returns `SavedEntry`; 예정 저장 분기는 P2에서 연결한다.

- [x] **Step 1:** 순수 계산·입력·DB 테스트를 작성한다. `ledger-fixtures.ts`에 `account(overrides:Partial<CashAccount>):CashAccount`, `tx(overrides:Partial<Transaction>):Transaction`를 정의한다. 기본 계좌는 시작 100,000원·2026-10-01, 기본 거래는 10,000원 식비 지출·2026-10-20이다.
  ```ts
  expect(calculateLedger([account({})], [tx({})], '2026-10-20', '2026-10').cashKrw).toBe('90000');
  expect(calculateLedger([account({openedOn:'2026-10-21'})], [tx({})], '2026-10-22', '2026-10').cashKrw).toBe('100000');
  expect(todayInZone(new Date('2026-10-31T15:00:00Z'),'Asia/Seoul')).toBe('2026-11-01');
  ```
  추가 단언: 100원 이체는 전체 잔액 불변·지출 0, 10,000원 지출+2,000원 환불은 순지출 8,000원, 투자 입금은 현금만 감소, 상환은 한 번만 지출 집계. `'', '-1', 'NaN', 'Infinity', '9223372036854775808'` 입력은 거부한다. 같은 키/같은 내용은 같은 ID·행 1개, 같은 키/다른 내용은 409, 타인 계좌/분류·여러 환불의 합이 원거래를 초과하는 사유 누락은 거부한다.
- [x] **Step 2:** `npm run test:unit -- tests/unit/ledger.test.ts tests/unit/ledger-input.test.ts` 및 `npm run test:integration -- tests/integration/ledger.integration.test.ts`; 위 동작의 실패를 확인한다.
- [x] **Step 3:** Decimal의 정밀도 60과 ROUND_HALF_UP을 사용한다. SQL은 계좌·분류·거래·요청 영수증 테이블, owner FK·RLS·version·중복 키 제약을 만든다. `save_transaction`/`delete_transaction` RPC는 `auth.uid()`를 사용하고 같은 트랜잭션에서 소유권·요청 해시·이체 양쪽 계좌·환불·version을 검사한다. definer 함수는 빈 search_path와 완전한 스키마 이름을 사용하며 사용자 ID를 요청에서 신뢰하지 않는다. 미래 실제 거래는 `FUTURE_DATE`로 거부하며 P2가 예정 처리한다. 부채 상환의 직접 저장은 P3의 상세 검증이 연결되기 전까지 허용하지 않는다. 계좌·분류 CRUD API도 사용자 문맥·보관·version을 따른다.
- [x] **Step 4:** 해당 단위·통합 테스트, `npm run db:types`, `npm run typecheck`를 통과시킨다. 잔액과 월 통계는 서버에 저장된 실제 거래로 계산해야 한다.
- [x] **Step 5:** F2 파일만 검토·스테이징하고 `git commit -m "feat: implement cash ledger and atomic transactions"`.

### Task F3: 빠른 입력과 기기 간 동기화

**Files:** 화면·구독 파일 생성. F1의 AppShell·홈 수정. `tests/e2e/ledger.spec.ts`, `tests/e2e/sync.spec.ts` 생성.

**Interfaces:**
- Consumes: F1 인증, F2 `LedgerSnapshot`, `TransactionInput`, `SavedEntry`, 원장 API.
- Produces: `useLedger(month:Month):{snapshot:LedgerSnapshot|null,error:string|null,refresh:()=>Promise<void>}`; `subscribeUserChanges(client:SupabaseClient<Database>,userId:string,onChange:()=>void):()=>void`; `QuickExpenseDialog({onSaved}:{onSaved:(result:SavedEntry)=>void}):ReactElement`.
- Produces: 계좌·분류 생성/보관과 거래 수정/삭제/환불·이체 화면. `/transactions`가 선택 월·분류·결제수단 필터를 적용한다.

- [x] **Step 1:** 브라우저에서 계좌와 식비 분류를 만든 뒤 빠른 입력·실행 취소·필터를 검사한다. 두 세션의 변경·409 충돌과 네트워크 저장 실패의 입력 보존도 검사한다.
  ```ts
  await page.getByRole('button',{name:'지출 추가'}).click();
  await page.getByLabel('금액').fill('10000');
  await page.getByRole('button',{name:'식비',exact:true}).click();
  await page.getByRole('button',{name:'저장',exact:true}).dblclick();
  await expect(page.getByTestId('month-expense')).toHaveText('10,000원');
  await expect(secondPage.getByTestId('month-expense')).toHaveText('10,000원');
  ```
  `secondPage`는 같은 사용자의 별도 context다. 추가 단언: 거래 1개, 실패 시 성공 알림 없음, 실행 취소 후 금액 0원, 오래된 version 수정은 최신값 안내, 금액·카테고리 입력에 접근 가능한 이름 제공.
- [x] **Step 2:** `npm run test:e2e -- tests/e2e/ledger.spec.ts tests/e2e/sync.spec.ts`로 UI와 동기화 실패를 확인한다.
- [x] **Step 3:** 서버 완료 후 저장 성공을 표시하고 재시도에는 같은 요청 키를 유지한다. 오늘 날짜·최근 결제수단을 기본값으로 두며 즐겨찾기·최근 분류를 제공한다. Supabase publication에 사용자 테이블을 등록하고 owner 필터·RLS로 구독한다. 알림·포커스·재진입에서 재조회하고 unmount/로그아웃 시 구독을 해제한다.
- [x] **Step 4:** 위 E2E와 F2 테스트·타입 검사를 통과시킨다. 휴대폰 너비 390px에서 실제 계좌·지출 저장·취소를 확인한다.
- [x] **Step 5:** F3 파일만 검토·스테이징하고 `git commit -m "feat: add quick expense entry and synchronized ledger views"`.
