import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
const env = {
  ...process.env,
  SUPABASE_HOME: path.resolve('.cache/supabase'),
  SUPABASE_INTERNAL_IMAGE_REGISTRY: 'docker.io',
};
try {
  const s = JSON.parse(readFileSync('.cache/local-backend/config.json', 'utf8'));
  const file = '.env.local',
    content = existsSync(file) ? readFileSync(file, 'utf8') : '';
  for (const [name, value] of Object.entries({
    NEXT_PUBLIC_SUPABASE_URL: s.url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: s.key,
    KASHFLOW_SNAPSHOT_SIGNING_KEY: s.snapshotKey,
  })) {
    if (!value) throw new Error('Local configuration unavailable');
    if (!new RegExp(`^${name}=`, 'm').test(content))
      appendFileSync(file, `\n${name}=${value}\n`, { mode: 0o600 });
  }
  if (process.argv.includes('--configure-only')) {
    console.log('로컬 연결 설정을 준비했습니다.');
    process.exit(0);
  }
  const child = spawn('npm', ['run', 'dev'], { env, stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', (code) => process.exit(code ?? 1));
} catch {
  console.error('로컬 Supabase를 먼저 시작해 주세요: npm run db:start');
  process.exit(1);
}
