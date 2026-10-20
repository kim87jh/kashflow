import { existsSync } from 'node:fs';
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const required = ['KIS_APP_KEY', 'KIS_APP_SECRET', 'COINGECKO_DEMO_API_KEY', 'MARKETAUX_API_TOKEN'];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length) {
  console.error('LIVE 미실행: 설정 누락 — ' + missing.join(', '));
  process.exit(2);
}
console.log('LIVE 필수 환경 변수 존재 확인. 실제 인증·연결·관련성은 이제 검사합니다.');
