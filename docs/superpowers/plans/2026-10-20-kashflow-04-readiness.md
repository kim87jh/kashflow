# Kashflow 모바일·운영 검증 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 앱을 모바일에서 설치·사용할 수 있게 하고 로컬 재시작과 필수 사용자 흐름·외부 실데이터 검증을 재현한다.

**Architecture:** 정적 자산만 캐시하는 작은 PWA 계층을 기존 앱에 추가한다. 로컬 통합 검사와 실제 제공처 검사는 별도 실행 경로로 두고 미실행 상태를 통과로 취급하지 않는다.

**Tech Stack:** [전체 계획의 고정 버전](2026-10-20-kashflow-implementation-plan.md#고정-버전과-명령), Web App Manifest, Service Worker, Playwright, Vitest.

**Spec:** [설계](../specs/2026-10-20-kashflow-design.md) §2–3, §8–12.

## Global Constraints

- 앱 셸과 정적 파일만 PWA 캐시에 저장한다.
- 로그아웃 시 메모리의 개인 데이터를 비운다.
- 저장 실패 시 입력 내용을 화면에 유지하여 재시도할 수 있게 한다.
- 키가 없거나 접근이 막힌 기능을 검증 완료로 표시하지 않는다.
- [전체 계획](2026-10-20-kashflow-implementation-plan.md)의 공통 규칙을 적용한다. 선행 조건: F1–F3·P1–P4·I1–I4. 외부 조건으로 I2/I3가 막히면 가능한 모바일·로컬 검증은 계속하고 전체 완료는 보류한다.

## Review Focus

- 320px 화면·모바일 키보드가 금액 입력과 저장 버튼을 가리지 않는다: M1 `mobile.spec.ts`.
- 저장 중 오프라인 전환 시 성공 알림 없이 입력·같은 요청 키가 유지된다: M1 `mobile.spec.ts`.
- 로그아웃·뒤로 가기·다른 탭에서도 개인 금액이 남지 않는다: M1 `privacy.spec.ts`.
- 서비스 워커 업데이트·오프라인 이동이 과거 개인 페이지를 복구하지 않는다: M1 `privacy.spec.ts`.
- 외부 키·권한이 없으면 live 검사는 명확한 미실행/차단 결과를 내며 0개 통과로 끝나지 않는다: M2 live 사전 검사.

## 파일 구조

- PWA: `src/app/manifest.ts`, `src/app/icon.svg`, `src/components/pwa-register.tsx`, `public/sw.js`, `public/offline.html`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/maskable-512.png`, `scripts/generate-icons.mjs`.
- 검증·운영: `scripts/install.sh`, `scripts/check-live-env.mjs`, `vitest.live.config.ts`, `tests/live/providers.live.test.ts`, `docs/development.md`, `docs/validation.md`.
- E2E: `tests/e2e/mobile.spec.ts`, `tests/e2e/privacy.spec.ts`, `tests/e2e/full-flow.spec.ts`.

### Task M1: 설치 가능한 모바일 흐름과 개인정보 캐시 보호

**Files:** PWA·아이콘·E2E 파일 생성. 기존 layout·AppShell·빠른 입력·private 응답 헤더·차트 UI·`.gitignore` 수정.

**Interfaces:**
- Consumes: 전체 앱 라우트, F3 빠른 입력·구독 해제, I4 차트.
- Produces: `/manifest.webmanifest`에 name `Kashflow`, short_name `Kashflow`, start_url `/`, display `standalone`, 192/512/maskable 아이콘을 제공한다.
- Produces: Service Worker는 같은 origin의 `/_next/static/`, `/icons/`, `/offline.html`만 캐시한다. API·인증·개인 HTML은 network-only이며 문서 요청 오프라인 실패 시 개인정보 없는 `offline.html`을 보여준다.

- [x] **Step 1:** 320px·390px·PC 너비에서 핵심 흐름과 아래 단언을 작성한다. 실제 모바일 키보드의 버튼 가림 여부는 수동 검증 항목에도 남긴다.
  ```ts
  await page.setViewportSize({width:320,height:640});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button',{name:'지출 추가'}).click();
  await expect(page.getByLabel('금액')).toBeFocused();
  await expect(page.getByRole('button',{name:'저장',exact:true})).toBeInViewport();
  ```
  추가 단언: 오프라인 저장 실패 시 입력 보존·성공 알림 없음; 온라인 재전송 거래 1개; 키보드 접근 가능한 탭·분류·차트 텍스트; 초과 상태는 텍스트 포함. 로그아웃→뒤로 가기·두 탭 로그아웃 후 개인 금액 없음, caches 저장 항목에 `/api/`·개인 HTML 없음, 오프라인 폴백에 금액 없음, 아이콘 URL과 manifest 200 응답을 검증한다.
- [x] **Step 2:** `npm run test:e2e -- tests/e2e/mobile.spec.ts tests/e2e/privacy.spec.ts`로 미구현 동작의 실패를 확인한다.
- [x] **Step 3:** Service Worker와 등록·새 버전 교체를 구현한다. `sharp`로 원본 SVG에서 192/512/maskable PNG를 생성하고 저장한다. 민감한 페이지·응답은 `Cache-Control: private, no-store`를 적용한다. 로그아웃 시 구독·상태를 비우고 다른 탭에 알리며 재진입 시 세션을 확인한다. 모바일 safe-area·키보드·포커스 복귀·숫자 키패드·다섯 탭·차트 텍스트를 마무리한다.
- [x] **Step 4:** 위 E2E·타입 검사·빌드를 통과한다. 지원 브라우저에서 설치 동작을 확인하고 지원하지 않는 브라우저에는 정상 웹 사용을 제공한다. 실제 기기 확인을 못 했으면 자동 브라우저 결과와 구분하여 보고한다.
- [x] **Step 5:** M1 파일을 검토·스테이징하고 `git commit -m "feat: deliver installable mobile Kashflow experience"`.

### Task M2: 재현 가능한 시작과 실데이터 검증

**Files:** 검증·운영 파일과 `tests/e2e/full-flow.spec.ts` 생성. `package.json`, `scripts/dev-local.mjs`, `playwright.config.ts`, `.env.example`, `README.md` 수정.

**Interfaces:**
- Consumes: F1 로컬 시작, I2 제공처·환율 어댑터, I3 실제 뉴스 어댑터, 모든 사용자 흐름.
- Produces: `scripts/install.sh`는 저장소에서 고정 도구 확인→`npm ci`→로컬 `.cache/playwright`에 Chromium 설치를 수행하고 작업 파일·lockfile·기존 환경 파일을 바꾸지 않는다. 필요한 OS 라이브러리는 실제 실패를 확인한 뒤 공식 설치 경로로 준비한다.
- Produces: `npm run test:live`는 `pretest:live = node scripts/check-live-env.mjs` 후 `vitest run --config vitest.live.config.ts`다. 사전 검사는 필요하면 무시된 `.env.local`을 비출력으로 읽고 KIS 두 키·CoinGecko 키·Marketaux 토큰 존재만 확인한다. 없으면 이름만 보고하고 exit 2로 끝내며 테스트가 실행됐다고 표시하지 않는다.
- Produces: `KASHFLOW_E2E_PRODUCTION=1`이면 Playwright가 이미 빌드한 `npm run start`를 새로 띄운다. 기존 임의 서버를 재사용하지 않는다.

- [x] **Step 1:** 전체 실제 사용자 흐름 E2E와 실제 제공처 검사 파일을 작성한다. 국내 005930/KRX, 미국 AAPL/NAS, 코인 bitcoin의 실제 시세·통화·시각, USD/KRW의 양수 환율·기준 날짜, 세 자산의 관련 뉴스·출처·발행 시각·HTTP(S) 링크를 확인한다. 빈 검색 결과는 검색 기능 전체의 성공으로 간주하지 않고 해당 시장의 관련성 확인 대기로 보고한다.
  ```ts
  expect(krQuote.currency).toBe('KRW');
  expect(usQuote.currency).toBe('USD');
  expect(Number(fx.rate)).toBeGreaterThan(0);
  expect(articles.every(a=>a.publisher && a.publishedAt && /^https?:/.test(a.url))).toBe(true);
  expect(articles.length).toBeGreaterThan(0);
  ```
  `full-flow.spec.ts`는 계좌 시작 1,000,000원→지출 10,000원→구독 생성/완료→한도 초과→상환 생성/취소→두 번째 세션 갱신→투자 오류 상태→로그아웃을 검사한다. E2E의 외부 fixture 사용과 실제 API 검사는 구분한다.
- [x] **Step 2:** 실제 환경 조건을 확인하고 사전 검사·새 E2E에서 미구현 동작의 실패를 기록한다. 값이 없거나 접근이 거부된 결과는 외부 차단으로 분류한다. 키를 새로 요청하기 전에 기존 바인딩·프록시 경로·필요한 읽기 작업을 확인한다.
- [x] **Step 3:** 설치·로컬 시작·사전 검사·운영 E2E 설정을 완성한다. live config는 기본 suite와 분리하고 fetch mock 없이 한 worker에서 순차 실행한다. 개발 DB는 migration up으로 보존한다. 새 프로세스로 `db:start`와 `dev:local`을 실행하고 이번 작업이 기동한 프로세스만 종료/재시작한 뒤 같은 거래를 읽어 지속성을 확인한다. 설치 스크립트 2회 실행 뒤 tracked 파일·lockfile 무변경을 확인한다. 포트·인증·도메인 문제는 구체적으로 진단하고 필요한 설정만 추가한다.
- [ ] **Step 4:** 아래 검사들을 실제 수행하고 `docs/validation.md`에 날짜·대상·결과·실행 수·차단 조건을 기록한다. 실패 원인을 설명하지 못한 필수 검사는 남겨두고 완료라고 표시하지 않는다.
  ```bash
  npm run test:unit
  npm run test:integration
  npm run typecheck
  npm run build
  KASHFLOW_E2E_PRODUCTION=1 npm run test:e2e
  npm run test:live
  git diff --check
  ```
  관련 변경 뒤 필요한 범위만 재실행한다. 정해진 검사가 통과하면 무관한 suite를 추가로 확대하지 않는다. API 한도·발급 대기와 미실행을 통과·실패·건너뜀과 구분한다.
- [x] **Step 5:** `docs/development.md`에 작동한 설치·시작·확인 명령, local/cloud 설정 분리, 개인 사용자 생성, API 키 이름·연결 조건·통신 호스트, 데이터 보존을 기록한다. 클라우드 설정 도구가 제공되면 검증한 `install_script`와 `start_skill`을 저장한다. start_skill에는 기존 체크아웃 사용·worktree 생성 금지·프로세스 재시작·준비 확인을 포함한다. 알려진 허용목록을 보존하고 새 도메인은 추가만 하며, 저장·현재 실행·게시를 구분한다. 도구가 없거나 저장되지 않았다면 문서 경로와 미저장 상태를 정확히 보고한다.
- [x] **Step 6:** 최종 변경을 독립 검토한다. Native는 전체 변경 한 번, 작업별 서브에이전트 방식은 각 작업 검토에 더해 전체 변경을 확인한다. 권한·금액·중복·시세 지연·모바일 입력·확인되지 않은 외부 조건을 중점 검토하고 발견된 결함을 수정·재검증한다. 문서·검증 파일을 스테이징한 뒤 `git commit -m "chore: verify reproducible Kashflow development workflow"`.

현재 Step 4의 로컬 자동 검증은 통과했으나 외부 실데이터 검증은 키·네트워크·Marketaux 공식 계약 대기로 남습니다. 전체 완료를 의미하지 않습니다. 세부 근거는 `docs/validation.md`를 확인합니다.
