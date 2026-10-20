# Kashflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 개인용 Kashflow에서 현금흐름·구독·예산·부채·국내/미국 주식·코인을 관리하고 PC·모바일 데이터를 동기화한다.

**Architecture:** Next.js의 인증된 서버 요청과 Supabase PostgreSQL/RLS를 사용한다. 금액·반복 일정·상환·평가 계산은 순수 함수로 분리하고 외부 제공처는 서버 어댑터로 격리한다. 독립적으로 검증 가능한 네 개의 계획을 순서대로 연결한다.

**Tech Stack:** Node.js 24.19.0, npm 11.9.0, Next.js, React, TypeScript, Tailwind CSS, Supabase, Decimal.js, Vitest, Playwright.

**Spec:** [Kashflow 제품·기술 설계](../specs/2026-10-20-kashflow-design.md)

## Global Constraints

- 앱 이름은 **Kashflow**다.
- 본인 계정으로 사용하며 PC와 모바일에서 같은 데이터를 동기화한다.
- 국내 주식·미국 주식·코인을 모두 관리한다.
- 원화 거래는 정수 원으로 저장한다.
- 거래일·예정일은 현지 날짜로 저장하고, 조회 시각·생성 시각은 UTC 타임스탬프로 저장한다. 월 경계는 사용자 시간대를 따른다.
- 예시 데이터는 명시적인 데모 화면·테스트에서만 사용하며 실제 포트폴리오 화면에 섞지 않는다.
- 사용자 요청 처리에는 사용자 세션을 사용한다. RLS를 우회하는 서비스 역할 키를 브라우저나 일반 사용자 API에 사용하지 않는다.
- 모든 하위 계획에 명세 §4의 계산 규칙, §6의 무결성, §8의 개인정보 조건을 적용한다.
- 작업 디렉터리는 `/workspace/kashflow`다. 클라우드 작업은 이미 격리되어 있으므로 기존 체크아웃을 사용하고 별도 Git worktree를 만들지 않는다.
- 이 문서는 실행 전 검토 대상이다. 제품 코드·패키지 설치·외부 프로젝트 생성은 계획 검토와 실행 방식 선택 후 시작한다. 명시한 스킬을 실행 환경에서 사용할 수 없으면 동일한 작업·검증·리뷰 절차를 직접 수행한다.

## Review Focus

| 입력·실패 조건 | 기대 동작 | 소유 작업·테스트 |
| --- | --- | --- |
| 저장 성공 후 응답 유실·같은 키의 다른 내용 | 같은 요청만 재사용, 다른 내용은 409 | F2 `ledger.integration.test.ts` |
| 월 경계·조기 납부·과거 연체 | 원래 회차 보존, 실제/예정/연체 각각 한 번 집계 | P2/P4 `forecast.test.ts` |
| 주가 일부 누락·환율 부재 | 부분합과 누락 표시, 완전 평가 스냅샷 저장 금지 | I1/I4 `valuation.test.ts`, `snapshots.integration.test.ts` |
| 시세 요청 중 다른 기기에서 보유량 변경 | 예전 보유량으로 최신 기록을 덮어쓰지 않음 | I4 `snapshots.integration.test.ts` |
| 로그아웃 후 재진입·오프라인 저장 | 재무 응답 캐시 금지, 저장 실패를 성공으로 표시하지 않음 | M1 `privacy.spec.ts`, `mobile.spec.ts` |

## 실행 순서와 독립 완료점

| 순서 | 계획 | 작업 | 완료 시 사용할 수 있는 기능 |
| --- | --- | --- | --- |
| 1 | [현금흐름 기반](2026-10-20-kashflow-01-foundation.md) | F1–F3 | 로그인, 계좌·카테고리·거래, 빠른 입력, 실제 잔액, 기기 간 동기화 |
| 2 | [예정 현금흐름](2026-10-20-kashflow-02-forecast.md) | P1–P4 | 예산, 구독·반복 일정, 부채, 월말·다음 달 전망 |
| 3 | [투자 연동](2026-10-20-kashflow-03-investments.md) | I1–I4 | 보유 내역, 시세·환율, 뉴스, 평가액 추이 |
| 4 | [모바일·운영 검증](2026-10-20-kashflow-04-readiness.md) | M1–M2 | 설치 가능한 PWA, 통합 사용자 흐름, 재현 가능한 로컬 실행, 실데이터 점검 |

각 계획은 앞 계획의 인터페이스를 소비한다. 같은 파일을 동시에 수정하지 않고 기본적으로 순차 실행한다. 외부 인증 대기 중에는 앞 계획의 개발·검증을 완료하되 투자 연동 전체가 끝났다고 표시하지 않는다.

## 고정 버전과 명령

2026-10-20 npm 레지스트리 메타데이터에서 확인했다. 아래 직접 의존성을 정확한 버전으로 선언하고 최초 설치 때 `package-lock.json`을 생성한다. 이후에는 `npm ci`를 사용한다. 현재 머신의 Docker 서버는 28.4.0이다.

| 구분 | 정확한 버전 |
| --- | --- |
| 런타임 | `next@16.4.2`, `react@19.3.1`, `react-dom@19.3.1`, `server-only@0.0.1` |
| 스타일·UI | `tailwindcss@4.3.3`, `@tailwindcss/postcss@4.3.3`, `postcss@8.5.31`, `lucide-react@1.59.0`, `recharts@3.10.1` |
| 인증·도메인 | `@supabase/ssr@0.12.7`, `@supabase/supabase-js@2.118.0`, `decimal.js@10.6.0`, `zod@4.6.7`, `date-fns@4.4.0`, `date-fns-tz@3.2.0` |
| 타입 | `typescript@7.0.2`, `@types/node@24.19.2`, `@types/react@19.3.0`, `@types/react-dom@19.3.0` |
| 테스트·개발 | `vitest@5.0.5`, `vite@8.3.4`, `@playwright/test@1.64.1`, `supabase@2.121.0`, `sharp@0.35.5` |

F1에서 다음 npm 스크립트를 정의한다. 테스트는 0개 통과를 허용하지 않는다.

| 명령 | 실행 내용 |
| --- | --- |
| `npm run dev` / `npm run start` | `next dev --hostname 0.0.0.0` / `next start --hostname 0.0.0.0` |
| `npm run typecheck` / `npm run build` | `next typegen && tsc --noEmit` / `next build` |
| `npm run test:unit` | `vitest run --config vitest.config.ts` |
| `npm run test:integration` | `KASHFLOW_TEST_LOCAL=1 vitest run --config vitest.integration.config.ts` |
| `npm run test:e2e` | `PLAYWRIGHT_BROWSERS_PATH=.cache/playwright playwright test` |
| `npm run db:start` / `npm run db:migrate` | `supabase start` / `supabase migration up --local` |
| `npm run db:types` | `supabase gen types typescript --local > src/lib/supabase/database.types.ts` |
| `npm run dev:local` | `node scripts/dev-local.mjs` |
| `npm run test:live` | M2에서 추가하는 실제 제공처 전용 검증 |

`.nvmrc`는 `24.19.0`, `packageManager`는 `npm@11.9.0`, Node engines는 `>=24.19.0 <25`로 고정한다. 설치·다운로드의 TLS·서명·체크섬 검증을 유지한다. 실패하면 오류와 공식 지원 범위를 조사하고 검증을 끄지 않는다.

## 공통 구현 결정

- 경로는 `/` 홈, `/transactions` 지출·예산, `/subscriptions` 구독·일정, `/debts` 부채, `/investments` 투자, `/login` 로그인이다. PC 사이드바와 모바일 하단 탭이 같은 다섯 주요 화면을 연다. 지출 추가 버튼은 항상 접근 가능하다.
- 한국어 문구, 밝은 중립 배경, 진한 글자와 초록 계열 강조, 숫자 자릿수 정렬을 사용한다. 금액은 원화 포맷과 의미 있는 상태 텍스트를 함께 표시한다.
- 공통 도메인 타입은 F2의 `src/modules/ledger/types.ts`, 인증 문맥은 F1의 `src/lib/auth.ts`가 소유한다. 하위 계획에서 이름을 바꾸면 소비 작업도 함께 수정한다.
- 클라이언트 API는 숫자 금액 대신 십진수 문자열을 주고받는다. 오류는 `{code, message, retryAt?}`로 정규화하며 인증 401, 소유권 403/404, 충돌 409, 입력 422, 제공처 502/503을 구분한다.
- 데이터베이스를 바꾼 작업은 `npm run db:migrate` 후 `npm run db:types`로 타입을 갱신한다. 보존 중인 개발 DB에 reset을 실행하지 않는다.
- 사용자 데이터의 직접 테이블 쓰기는 허용하지 않고, 소유권·version·필드 검증을 적용한 RPC만 쓰기 권한을 가진다. 클라이언트 SDK로 RPC 검증을 우회할 수 없어야 한다.
- 테스트 파일 이름의 `*.test.ts`는 Vitest, `*.spec.ts`는 Playwright가 실행한다. 단위 테스트와 로컬 DB 통합 테스트의 include를 분리하고 live 파일은 기본 suite에서 제외한다.
- 공용 시장 캐시는 서버 프로세스의 제한된 메모리 캐시로 시작한다. 명세의 `market_cache` 엔터티를 이 캐시 계약으로 구현하며 일반 사용자 요청에 서비스 역할 키를 도입하지 않는다. 평가 이력은 PostgreSQL에 남긴다.
- Supabase 로컬 개발의 공개 키만 `.env.local`에 연결한다. 테스트 관리 키는 로컬 테스트 헬퍼 메모리에서만 사용하며 브라우저·앱 일반 API·출력에 전달하지 않는다.
- 문서의 테스트 코드는 핵심 단언이다. 각 작업이 소유하는 테스트 파일에 명시한 모든 사례를 실제 테스트로 구현하고 실패→구현→성공을 확인한다. 검증 출력과 실행하지 못한 검사는 구분한다.

## 최종 검토와 실행 방식

이 계획의 13개 작업을 직접 순차 구현하는 **Native 방식**을 추천한다. 거래·일정·상환이 같은 데이터 모델을 공유하므로 인터페이스를 한 흐름에서 유지하기 쉽고, 작업마다 새 문맥을 준비하는 비용을 줄일 수 있다. 이 방식에서는 구현 후 전체 변경을 독립 검토하며, 서브에이전트 방식은 작업별 독립 구현·검토 비용을 감수하고 더 촘촘한 검토를 원하는 경우 선택한다.

2026-10-20 현재 로컬 구현·단위/DB/프로덕션 브라우저 검증을 완료했다. 실제 제공처·호스팅·물리 기기 검증의 대기 조건과 독립 리뷰 수정 결과는 [검증 기록](../../validation.md)에 정리한다. 외부 실데이터 확인 전에는 투자 연동 전체가 완료되었다고 표시하지 않는다.
