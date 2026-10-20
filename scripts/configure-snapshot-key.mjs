import { execFileSync } from 'node:child_process';
const key = process.env.KASHFLOW_SNAPSHOT_SIGNING_KEY,
  database = process.env.KASHFLOW_DATABASE_URL;
if (!key || !/^[0-9a-f]{64}$/.test(key) || !database) {
  console.error('서버 비공개 64자리 hex 서명 키와 DB 연결 환경 변수가 필요합니다.');
  process.exit(2);
}
try {
  execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-At'], {
    env: { ...process.env, PGDATABASE: database },
    input: `insert into kashflow_private.snapshot_key(id,secret) values(true,'${key}') on conflict(id) do update set secret=excluded.secret;`,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  console.log('비공개 평가 이력 서명 키를 DB에 설정했습니다. 앱 서버에도 같은 키를 설정해 주세요.');
} catch {
  console.error('DB 서명 키 설정에 실패했습니다. 연결 권한과 migration 적용 여부를 확인해 주세요.');
  process.exit(1);
}
