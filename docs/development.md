# Kashflow 개발과 개인 사용

## 로컬 시작

Node.js 24.19.0, npm 11.9.0, Docker가 필요합니다. 기존 `/workspace/kashflow` 체크아웃을 사용합니다.

```bash
bash scripts/install.sh
npm run db:start
npm run dev:local
```

브라우저에서 `http://localhost:3000`을 엽니다. 설치 스크립트는 lockfile로 설치하고 시스템 Chromium이 있으면 사용합니다. 없으면 Playwright Chromium을 `.cache/playwright`로 다운로드합니다. 이 환경에서는 브라우저 다운로드가 403으로 막혀 시스템 Chromium을 검증했습니다. 시스템 브라우저와 Playwright 기본 브라우저의 버전은 다를 수 있습니다.

다른 개인 터미널에서 `npm run user:create`로 본인 계정을 만듭니다. 이메일과 비밀번호는 직접 입력하며 비밀번호는 출력하지 않습니다. 공개 회원가입과 테스트 이메일 발송은 비활성화합니다. 테스트는 로컬 임시 계정만 만들고 종료 후 삭제합니다.

`npm run db:start`는 기존 자료를 초기화하지 않습니다. 데이터는 Docker volume `kashflow-postgres`에 남고 아직 실행하지 않은 migration만 적용합니다. `.cache/local-backend`에는 자동 생성한 로컬 비공개 자격 정보가 있습니다. `.env.local`에는 없는 연결 변수만 추가합니다. 이 파일들은 커밋하거나 출력하지 않습니다. 개발 서버를 종료해도 DB는 유지됩니다. 필요할 때 `node scripts/local-backend.mjs stop`으로 해당 로컬 서비스만 정지할 수 있습니다.

로컬 PostgreSQL은 `127.0.0.1:54322`, 인증·REST·Realtime 게이트웨이는 `127.0.0.1:54321`입니다. Next 개발/프로덕션은 3000 포트를 사용합니다. 개발 결과물은 `.next-dev`, 프로덕션 빌드는 `.next`로 분리했습니다.

Docker VFS 저장 공간 때문에 전체 Supabase CLI 스택 대신 PostgreSQL 17 Alpine과 공식 GoTrue/PostgREST/Realtime/Kong 서비스만 실행합니다. Realtime에 필요한 wal2json은 공식 소스의 고정 체크섬과 고정 이미지의 격리된 빌드로 준비합니다. TLS·서명·체크섬 검증을 끄지 않습니다. 선택적 Studio는 실행하지 않습니다.

## PC와 모바일에서 함께 사용

실제 기기 간 사용에는 접근 가능한 HTTPS 앱 주소와 Supabase 프로젝트가 필요합니다. 로컬 `127.0.0.1` 주소는 다른 기기에서 접근할 수 없습니다. 이 작업은 외부 Supabase 프로젝트 생성이나 앱 배포를 실행하지 않았습니다.

1. 개인 Supabase 프로젝트에 `supabase/migrations`의 SQL을 이름 순서대로 적용합니다. 공개 가입을 끄고 관리 콘솔에서 본인 사용자를 생성합니다. RLS와 RPC 권한을 유지합니다.
2. 호스팅 앱의 `NEXT_PUBLIC_SUPABASE_URL`과 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 설정합니다. 공개 변수는 빌드에 포함되므로 바꾸면 다시 빌드합니다. 일반 사용자 API에는 서비스 역할 키를 설정하지 않습니다.
3. 평가 이력을 쓰려면 안전하게 생성한 32바이트 hex 키를 앱 서버의 `KASHFLOW_SNAPSHOT_SIGNING_KEY`에 비공개 설정하고 같은 키를 DB에 한 번 provision합니다. DB 관리자 터미널에서 `KASHFLOW_DATABASE_URL`과 서명 키가 설정된 상태로 `node scripts/configure-snapshot-key.mjs`를 실행합니다. 이 유지보수 전용 DB URL은 앱 서버나 브라우저에 필요하지 않습니다. 로컬은 bootstrap이 자동으로 처리합니다.
4. `npm run build` 후 `npm run start`로 실행합니다. HTTPS 리버스 프록시/호스팅 설정과 실제 기기 인증·동기화를 확인합니다.
5. 모바일 브라우저 메뉴의 “홈 화면에 추가” 또는 “앱 설치”를 사용합니다. iPhone은 Safari 공유 메뉴의 “홈 화면에 추가”를 사용합니다. 설치 UI를 지원하지 않는 브라우저에서도 웹으로 사용할 수 있습니다.

서비스 워커는 정적 파일과 공개 오프라인 안내만 캐시합니다. 재무 API·인증·개인 페이지는 캐시하지 않습니다. 오프라인에서 기록을 새로 저장하지 않으며 열린 화면의 입력을 유지합니다. 연결을 복구한 뒤 같은 요청으로 다시 저장합니다. 로그아웃하면 메모리를 비우고 다른 탭에도 알립니다.

## 시세와 뉴스

| 변수 | 용도 | HTTPS 목적지 |
| --- | --- | --- |
| `KIS_APP_KEY`, `KIS_APP_SECRET` | KIS 국내·미국 주식, 서버 토큰 발급 | `openapi.koreainvestment.com:9443` |
| `COINGECKO_DEMO_API_KEY` | CoinGecko Demo 코인 종합 시세 | `api.coingecko.com` |
| `MARKETAUX_API_TOKEN` | Marketaux 뉴스 | `api.marketaux.com` |
| 별도 키 없음 | Frankfurter 일별 기준환율 | `api.frankfurter.dev` |

키는 `.env.local` 또는 호스팅의 비공개 환경 변수에만 설정합니다. `NEXT_PUBLIC_` 접두사를 붙이지 않습니다. 클라우드 프록시가 자격 정보를 주입하는 경우 해당 목적지와 변수 이름의 바인딩도 필요합니다. `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`와 `NODE_EXTRA_CA_CERTS`를 보존하며 Node 24의 `--use-env-proxy` 옵션으로 외부 요청을 보냅니다. 프록시 우회나 TLS 검증 해제를 사용하지 않습니다.

현재 실행 환경에는 제공처 키 4개가 없고, 네트워크 정책이 이들 목적지의 CONNECT를 거부합니다. 초안에 필요한 이름과 목적지는 저장했지만 게시되지 않았습니다. Marketaux 공식 문서·검색 연산·시장별 지원은 아직 확인하지 못했습니다. 테스트 fixture는 합성 응답이며 실제 자산에 사용하지 않습니다. 상세 상태는 [검증 기록](validation.md)을 확인하세요.

주식은 REST 조회이며 실시간 스트리밍을 구현하지 않았습니다. 제공처가 시세 시각/지연 여부를 주지 않으면 미제공으로 표시합니다. 코인의 24시간 변화는 주식의 전일 종가 대비와 구분합니다. 60초 자동 갱신은 직접 켜며 숨긴 탭에서는 멈춥니다. 뉴스 결과는 종목 식별자 일치와 이름 검색 결과를 구분합니다. 완전하고 오류 없는 평가만 계좌·서울 날짜별 이력으로 저장합니다. 갱신에 실패해 이전 가격을 쓸 때는 마지막 성공 조회 시각과 현재 시도 시각을 구분해 표시합니다.

## 검증 명령

```bash
npm run test:unit
npm run test:integration
npm run typecheck
npm run build
# 3000 포트에서 실행 중인 이 작업의 개발 서버를 먼저 종료합니다.
KASHFLOW_E2E_PRODUCTION=1 npm run test:e2e
npm run test:live
npm run format:check
git diff --check
```

프로덕션 E2E는 기존 서버를 재사용하지 않고 새 `npm run start`를 띄웁니다. 브라우저 테스트끼리는 결과 파일 충돌을 피하려고 순차 실행합니다. live suite는 별도 설정이며 fetch mock을 사용하지 않습니다. 필수 키가 없으면 사전 검사에서 변수 이름만 보고하고 exit 2로 종료합니다. 이는 “0개 테스트 통과”가 아닙니다. 키가 있어도 실제 인증·접속·응답·각 시장의 뉴스 관련성 검사가 통과해야 외부 연동 검증 완료입니다.
