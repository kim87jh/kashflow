# Kashflow 투자 연동 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 직접 등록한 국내·미국 주식·코인의 평가액과 관련 뉴스를 실제 제공처 데이터로 갱신한다.

**Architecture:** 보유 내역은 사용자 RLS 데이터이며 시세·환율·뉴스는 서버 어댑터가 조회한다. 평가 계산은 제공처와 분리하고 완전한 평가 결과만 버전 검사를 거쳐 이력에 저장한다.

**Tech Stack:** [전체 계획의 고정 버전](2026-10-20-kashflow-implementation-plan.md#고정-버전과-명령), native fetch, Decimal.js, Recharts.

**Spec:** [설계](../specs/2026-10-20-kashflow-design.md) §3–9, §10 외부 연동.

## Global Constraints

- 국내 주식·미국 주식·코인을 모두 관리한다.
- 코인은 심볼만으로 구분하지 않고 CoinGecko ID를 저장한다.
- 제공처의 지연 시세를 실시간으로 표시하지 않는다.
- API 미설정 시 연결 필요 상태를 표시한다.
- 부분합을 전체 자산 기록으로 저장하지 않는다.
- [전체 계획](2026-10-20-kashflow-implementation-plan.md)의 공통 규칙을 적용한다. 선행 조건: F1–F3, P1–P4의 통합 확인. I1의 순수 계산은 인증 정보 없이 진행할 수 있다.

## Review Focus

- 동일 심볼의 다른 거래소·코인은 별도 식별자로 남는다: I1 보유 내역·I3 뉴스 테스트.
- 극소 수량·누락 시세·환율 부재는 정밀도 손실이나 거짓 전체합을 만들지 않는다: I1 평가 테스트.
- 401·429·동시 새로고침은 무한 재시도·키 출력·중복 호출을 만들지 않는다: I2 전송·캐시 테스트.
- 늦게 끝난 요청이 변경된 보유량의 평가액을 덮어쓰지 않는다: I4 스냅샷 통합 테스트.
- 공급자 검색 오탐·위험 URL·발행 시각 누락은 검증된 관련 기사로 표시하지 않는다: I3 뉴스 테스트.

## 파일 구조

- 보유·평가: `src/modules/investments/{types,value}.ts`, `src/modules/investments/server/{holdings,snapshots}.ts`, `src/modules/investments/ui/{holdings-form,investment-page,valuation-chart}.tsx`.
- 제공처: `src/modules/market/{types,cache}.ts`, `src/modules/market/server/{config,kis-token,kis,coingecko,frankfurter,refresh}.ts`, `src/modules/news/{types,normalize}.ts`, `src/modules/news/server/marketaux.ts`, `src/modules/news/ui/news-list.tsx`.
- 라우트: `src/app/(app)/investments/page.tsx`, `src/app/api/investments/accounts/route.ts`, `src/app/api/investments/holdings/route.ts`, `src/app/api/investments/[accountId]/refresh/route.ts`, `src/app/api/investments/[accountId]/history/route.ts`, `src/app/api/news/route.ts`.

### Task I1: 보유 내역과 정확한 평가 계산

**Files:** 보유 타입·계산·서버·폼·계좌/보유 API와 `src/modules/market/types.ts` 생성. `supabase/migrations/202610200006_investments.sql`, `tests/unit/valuation.test.ts`, `tests/integration/holdings.integration.test.ts`, `tests/support/investment-fixtures.ts` 생성.

**Interfaces:**
- Consumes: F1 `SessionContext`, F2 `Money`, `LocalDate`, `MutationMeta`.
- Produces: `Instrument={id:string,assetClass:'kr_stock'|'us_stock'|'crypto',exchange:string,code:string,providerId:string,name:string,currency:'KRW'|'USD',newsAliases:string[]}`; `Holding={id:string,accountId:string,instrumentId:string,quantity:string,averageCost:string,version:number}`.
- Produces (`market/types.ts`): `Quote={instrumentId:string,price:string,currency:'KRW'|'USD',change:string|null,changePct:string|null,changePeriod:'previous_close'|'24h'|null,provider:string,asOf:string|null,fetchedAt:string,delayed:boolean|null}`; `Fx={base:'USD',quote:'KRW',rate:string,referenceDate:LocalDate,provider:string,fetchedAt:string}`.
- Produces: `PortfolioValuation={complete:boolean,totalKrw:Money|null,partialKrw:Money,missing:string[],rows:PositionValuation[]}`; `PositionValuation={holdingId:string,valueLocal:string|null,pnlLocal:string|null,valueKrw:Money|null,pnlKrw:Money|null}`; `valuePortfolio(holdings:Holding[],instruments:Instrument[],quotes:Quote[],fx:Fx|null):PortfolioValuation`.
- Produces: `getHoldings(ctx:SessionContext,accountId?:string):Promise<{holdings:Holding[],instruments:Instrument[],version:string}>`; `saveHolding(ctx:SessionContext,input:Omit<Holding,'id'|'version'> & {id?:string},meta:MutationMeta):Promise<Holding>`; `deleteHolding(ctx:SessionContext,id:string,meta:MutationMeta):Promise<void>`.
- Produces: `fingerprintHoldings(holdings:Holding[]):string` (`server/holdings.ts`). id 오름차순의 `id:version`들을 쉼표로 연결한 문자열의 SHA-256 hex를 사용하며 SQL RPC도 같은 순서·형식을 따른다. `getHoldings.version`은 이 값이다. `saveInvestmentAccount(ctx:SessionContext,input:{id?:string,name:string,kind:'brokerage'|'exchange',archived:boolean},meta:MutationMeta):Promise<{id:string,name:string,kind:'brokerage'|'exchange',archived:boolean,version:number}>`도 제공한다.

- [x] **Step 1:** `investment-fixtures.ts`에 기본 계좌와 `instrument(overrides?:Partial<Instrument>):Instrument`, `holding(overrides?:Partial<Holding>):Holding`, `quote(overrides?:Partial<Quote>):Quote`를 정의해 다음을 테스트한다.
  ```ts
  // 미국 주식 2주, 평균 $100, 현재 $110, USD/KRW 1400:
  expect(valuation).toMatchObject({complete:true,totalKrw:'308000',missing:[]});
  expect(valuation.rows[0]).toMatchObject({pnlLocal:'20',pnlKrw:'28000'});
  // 같은 보유 내역에 환율이 없으면:
  expect(noFx).toMatchObject({complete:false,totalKrw:null,partialKrw:'0'});
  ```
  추가 단언: 18자리 수량 유지, 중간 반올림 없이 최종 원화 합산, 0 보유량, 음수 수량·매수가와 12자리 초과 가격 거부, 같은 심볼/다른 providerId 구분, 여러 계좌 같은 종목 합산, 보유 수정이 현금 거래를 만들지 않음, 다른 사용자 접근 거부.
- [x] **Step 2:** `npm run test:unit -- tests/unit/valuation.test.ts`, `npm run test:integration -- tests/integration/holdings.integration.test.ts`로 실패를 확인한다.
- [x] **Step 3:** 계좌·종목·보유 테이블과 owner FK·수량 정밀도·버전 제약을 만든다. 종목 목록은 공용 읽기, 신규 식별자 등록은 인증된 사용자 요청을 서버에서 검증한다. 보유 추가·수정·삭제 RPC는 먼저 같은 투자 계좌 행을 잠가 스냅샷 쓰기와 직렬화한다. 보유 CRUD·계좌별 집계와 현지 손익·현재 환율 환산을 구현한다. 실현손익·환차손익으로 잘못 표시하지 않는다.
- [x] **Step 4:** 위 테스트와 타입 검사를 통과한다. 보유 데이터만 있고 API 설정이 없는 화면은 연결 필요 상태여야 하며 임의 가격을 보여주지 않는다.
- [x] **Step 5:** I1 파일을 검토·스테이징하고 `git commit -m "feat: manage holdings and precise portfolio valuations"`.

### Task I2: 실제 시세·환율 어댑터와 제한된 새로고침

**Files:** 시장 타입·캐시·서버 제공처 파일 생성/확장. `tests/unit/market-cache.test.ts`, `tests/unit/market-adapters.test.ts`, `tests/fixtures/providers/{kis-kr,kis-us,coingecko,frankfurter}.json` 생성.

**Interfaces:**
- Consumes: I1 `Instrument`, `Quote`, `Fx`, `getHoldings`.
- Produces: `ProviderError={code:'missing_config'|'auth'|'rate_limit'|'network'|'unsupported'|'malformed',message:string,retryAt:string|null}`; `Result<T>={ok:true,value:T}|{ok:false,error:ProviderError}`; `MarketProvider={getQuotes:(instruments:Instrument[],signal:AbortSignal)=>Promise<{quotes:Quote[],errors:Record<string,ProviderError>}>}`.
- Produces: `getKisToken(now:Date):Promise<string>`; `getFx(signal:AbortSignal):Promise<Result<Fx>>`; `getOrLoad<T>(key:string,ttlMs:number,load:()=>Promise<T>,now:Date):Promise<{value:T|null,error:ProviderError|null,stale:boolean}>`.
- 캐시 loader는 성공 데이터만 반환하고 실패 시 `ProviderError`를 던진다. refresh는 어댑터의 실패 Result를 이 오류로 변환하고 실패 객체를 성공 값으로 캐시하지 않는다.
- Produces: `MarketRefresh={quotes:Quote[],fx:Fx|null,errors:Record<string,ProviderError>,nextAllowedAt:string|null,fetchedAt:string}`; `refreshMarket(ctx:SessionContext,instrumentIds:string[],now:Date):Promise<MarketRefresh>`.

- [x] **Step 1:** 공식 문서와 사용자 인증 메타데이터/변수의 이름·존재를 확인한다. 명세 §12에서 막힌 문서·9443 통신을 재검증한다. 설정이 없다면 안전한 환경 설정에 요구사항만 추가하고 다른 작업을 진행한다. 제공처 응답 fixture는 공식 예제 또는 비밀값을 제거한 실제 응답에서 작성한다. 실제 제공처를 확인할 수 없으면 이 작업의 연동 검증은 대기로 보고한다.
- [x] **Step 2:** 주식 KRW/USD·코인 ID·환율 날짜 매핑, 잘못된 응답, 인증·한도 오류·토큰 redaction을 테스트한다. 가짜 타이머로 아래 캐시 단언을 작성한다.
  ```ts
  const now = new Date('2026-10-20T00:00:00Z');
  const load = vi.fn().mockResolvedValue({price:'100'});
  await Promise.all([getOrLoad('kr:005930',60000,load,now),getOrLoad('kr:005930',60000,load,now)]);
  expect(load).toHaveBeenCalledTimes(1);
  await getOrLoad('kr:005930',60000,load,new Date(now.getTime()+59000));
  expect(load).toHaveBeenCalledTimes(1);
  ```
  만료 후 호출 1회 추가, 429의 retryAt 이전 외부 호출 0회, 401 반복 0회, 프록시 403은 인증 누락과 다른 network 오류, 실패 시 기존 가격+오류 보존, 보유하지 않은 종목 조회 거부, 로그에 앱키/토큰 없음도 단언한다.
- [x] **Step 3:** `npm run test:unit -- tests/unit/market-cache.test.ts tests/unit/market-adapters.test.ts`로 실패를 확인한다.
- [x] **Step 4:** KIS 국내·해외 현재가, CoinGecko Demo, Frankfurter 어댑터를 구현한다. KIS 토큰은 만료 600초 전부터 서버 메모리에서 single-flight 갱신하며 브라우저·공용 시장 캐시에 넣지 않는다. 시세 60초·환율 12시간 캐시, 최대 1,000개 LRU 항목, 8초 타임아웃을 적용한다. 제공처의 더 엄격한 한도·Retry-After를 우선하고 인증 실패를 반복하지 않는다. 코인의 24시간 변화를 주식 전일 종가 대비와 구분한다.
- [x] **Step 5:** 위 테스트·타입 검사를 통과한다. 실제 외부 호출의 통과 여부는 M2 전용 검사로 별도 기록한다. `git commit -m "feat: integrate stock crypto and FX providers with safe refresh"`.

### Task I3: 보유 종목 관련 뉴스

**Files:** 뉴스 타입·정규화·Marketaux 서버·UI·API 생성. `tests/unit/news.test.ts`, `tests/unit/news-provider.test.ts`, `tests/fixtures/providers/marketaux.json` 생성.

**Interfaces:**
- Consumes: I1 `Instrument`, I2 `ProviderError`, `getOrLoad`, F1 사용자 문맥.
- Produces: `Article={title:string,publisher:string,publishedAt:string,url:string,instrumentId:string,relevance:'entity'|'keyword',summary:string|null}`; `normalizeArticles(raw:unknown,instrument:Instrument):Article[]`.
- Produces: `getNews(ctx:SessionContext,instrumentId:string,now:Date):Promise<{articles:Article[],error:ProviderError|null,fetchedAt:string|null}>`.

- [ ] **Step 1 (공식/실데이터 계약 확인 대기):** Marketaux 공식 응답 계약과 인증·호출량·국내/미국/코인 검색 지원을 확인하고 fixture를 만든다. 테스트에서 같은 심볼의 다른 회사, 코인 동명, 중복 URL, 시간대, URL scheme을 검사한다.
  ```ts
  expect(normalizeArticles([{url:'javascript:alert(1)'}], instrument)).toEqual([]);
  // 공식 응답 구조의 정상 기사 fixture:
  expect(articles[0]).toMatchObject({instrumentId:instrument.id,relevance:'entity'});
  expect(new Set(articles.map(x=>x.url)).size).toBe(articles.length);
  ```
  제목·출처·발행 시각·HTTP(S) 원문이 없는 기사는 제외한다. keyword 결과는 직접 종목 연관으로 단정하지 않는다. 오류에 원문 api_token 쿼리 값이 포함되지 않아야 한다.
- [x] **Step 2:** `npm run test:unit -- tests/unit/news.test.ts tests/unit/news-provider.test.ts`로 실패를 확인한다.
- [x] **Step 3:** 정식 이름·거래소·심볼·aliases로 검색하고 최신순 최대 3개를 30분 캐시한다. 키가 없거나 쿼터가 부족하면 명확한 상태를 보여준다. JSX 텍스트로 표시하고 HTML을 주입하지 않는다. 링크는 안전한 외부 탐색 속성과 출처·시각을 제공한다.
- [x] **Step 4:** 위 테스트와 타입 검사를 통과한다. 국내·미국·코인 각각의 실제 뉴스 관련성은 M2에서 확인하며 검색 결과가 없음을 가짜 기사로 채우지 않는다.
- [x] **Step 5:** I3 파일을 검토·스테이징하고 `git commit -m "feat: show sourced news for owned instruments"`.

### Task I4: 평가 이력과 투자 화면 통합

**Files:** 투자 페이지·평가 차트·스냅샷 서버·refresh/history 라우트 생성. `supabase/migrations/202610200007_snapshots.sql`, `tests/integration/snapshots.integration.test.ts`, `tests/e2e/investments.spec.ts` 생성.

**Interfaces:**
- Consumes: I1 평가·보유 버전, I2 `MarketRefresh`, I3 기사 UI.
- Produces: `SnapshotWrite={status:'saved'|'incomplete'|'conflict',date:LocalDate}`; `saveValuationSnapshot(ctx:SessionContext,accountId:string,expectedHoldingsVersion:string,valuation:PortfolioValuation,market:MarketRefresh):Promise<SnapshotWrite>`.
- Produces: `getValuationHistory(ctx:SessionContext,accountId:string):Promise<Array<{date:LocalDate,totalKrw:Money}>>`; `/api/investments/[accountId]/refresh`는 서버에서 보유조회→시세조회→평가→버전검사 저장을 수행한다. 클라이언트가 보낸 평가금액을 신뢰하지 않는다.

- [x] **Step 1:** 완전/부분 평가·서울 날짜·동일 날짜 upsert·동시 보유 수정 테스트를 작성한다. fixture 시세는 E2E의 전송 경계에서만 주입한다.
  ```ts
  expect(incompleteWrite.status).toBe('incomplete');
  expect(await countSnapshots()).toBe(0); // 해당 테스트의 생성 계좌만 조회하는 helper
  // 시세 요청 시작 뒤 holding.version 변경:
  expect(staleWrite.status).toBe('conflict');
  ```
  추가 단언: 정상 결과는 사용자/계좌/날짜에 1개, 다른 사용자 조회 불가, 기록 없는 날짜는 차트 null/gap, 부분합에 전체합 라벨 없음. 시세 조회 중 새로운 보유 종목이 추가된 경우도 conflict다. 모든 가격이 남아 있어도 갱신 오류로 만료 캐시를 사용했다면 새 스냅샷을 저장하지 않는다. 브라우저에서는 탭 숨김 시 주기 요청 0회·재표시 후 갱신·오래된 응답 폐기를 검증한다.
- [x] **Step 2:** `npm run test:integration -- tests/integration/snapshots.integration.test.ts`, `npm run test:e2e -- tests/e2e/investments.spec.ts`로 실패를 확인한다.
- [x] **Step 3:** 원자적 RPC에서 I1과 같은 투자 계좌 행을 잠근 뒤 보유 fingerprint를 검사하고 필요한 시세·환율이 유효한 완전 평가만 upsert한다. 만료 캐시 사용 오류가 있으면 기존 기록을 보존한다. 요청 중 보유가 바뀌면 기존 기록을 보존하고 재조회한다. 투자 화면에 계좌·통화·손익·새로고침·60초 자동 갱신 opt-in·마지막 시각·뉴스·이력을 연결한다. Recharts의 `connectNulls=false`와 텍스트 요약을 제공한다.
- [x] **Step 4:** 위 테스트, I1–I3 테스트, 타입 검사·빌드를 통과한다. 외부 연동 미설정과 실제 조회 실패가 원장 화면에 영향을 주지 않는지 확인한다.
- [x] **Step 5:** I4 파일을 검토·스테이징하고 `git commit -m "feat: add portfolio refresh and verified valuation history"`.
