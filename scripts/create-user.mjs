import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createClient } from '@supabase/supabase-js';
const c = JSON.parse(readFileSync('.cache/local-backend/config.json', 'utf8'));
if (!['localhost', '127.0.0.1'].includes(new URL(c.url).hostname))
  throw new Error('로컬 계정 생성만 지원합니다.');
const rl = createInterface({ input: stdin, output: stdout });
const email = await rl.question('개인 계정 이메일: ');
rl.close();
if (!stdin.isTTY) {
  console.error('비밀번호를 안전하게 입력할 수 있는 개인 터미널에서 실행해 주세요.');
  process.exit(1);
}
stdout.write('비밀번호 (8자 이상): ');
stdin.setRawMode(true);
stdin.resume();
stdin.setEncoding('utf8');
const password = await new Promise((resolve) => {
  let value = '';
  const listener = (chunk) => {
    for (const char of chunk) {
      if (char === '\u0003') process.exit(130);
      if (char === '\r' || char === '\n') {
        stdin.off('data', listener);
        stdin.setRawMode(false);
        stdin.pause();
        stdout.write('\n');
        resolve(value);
        return;
      }
      if (char === '\u007f') {
        value = value.slice(0, -1);
        continue;
      }
      value += char;
    }
  };
  stdin.on('data', listener);
});
if (password.length < 8) {
  console.error('비밀번호는 8자 이상이어야 합니다.');
  process.exit(1);
}
const client = createClient(c.url, c.adminKey, { auth: { persistSession: false } });
const { error } = await client.auth.admin.createUser({
  email: email.trim(),
  password,
  email_confirm: true,
});
if (error) {
  console.error('사용자를 생성하지 못했습니다. 이메일 형식이나 기존 계정을 확인해 주세요.');
  process.exit(1);
}
console.log('개인 계정을 만들었습니다. 앱에서 로그인해 주세요.');
