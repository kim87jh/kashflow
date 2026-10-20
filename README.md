# Kashflow

개인의 현금흐름·구독·예산·상환·투자자산을 정리하는 한국어 웹앱입니다.

## 로컬 개발

Node.js 24.19.0, npm 11.9.0, 실행 중인 Docker가 필요합니다.

```bash
npm ci
npm run db:start
npm run dev:local
```

로컬 DB는 Docker volume `kashflow-postgres`에 보존합니다. 시작 명령은 기존 자료를 초기화하지 않으며 아직 적용하지 않은 SQL migration만 실행합니다. 기본 Supabase 확장 이미지 대신 PostgreSQL 17 Alpine과 공식 GoTrue·PostgREST·Realtime·Kong 이미지를 사용하여 Docker VFS의 저장 공간 사용량을 줄였습니다. 외부 Supabase 프로젝트에서는 해당 프로젝트의 URL과 공개 클라이언트 키를 `.env.local`에 설정합니다.

공개 회원가입은 비활성화합니다. 로컬 개인 계정은 `npm run user:create`로 만들고, 호스팅 Supabase는 관리 콘솔에서 개인 사용자를 생성합니다. 실제 비밀번호나 API 키를 저장소에 기록하지 않습니다.

## 검증

```bash
npm run test:unit
npm run test:integration
npm run test:e2e
npm run typecheck
npm run build
```

통합·브라우저 테스트는 로컬 전용 임시 계정을 생성하고 종료 후 정리합니다. Chromium이 시스템에 있으면 사용하고, 없으면 Playwright Chromium을 `.cache/playwright`에 설치합니다. 환경 변수와 테스트 결과는 Git에서 제외됩니다.

설계와 구현 계획은 `docs/superpowers/`에 있습니다. 시세·뉴스 실데이터 검증은 외부 API 설정이 필요하며 로컬 원장 검증과 구분합니다.
