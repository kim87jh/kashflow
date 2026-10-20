import { it, expect } from 'vitest';
import { hasSameOrigin } from '@/lib/request-origin';
it('내부 bind 주소와 실제 접속 Host가 달라도 같은 origin을 허용한다', () => {
  expect(
    hasSameOrigin(
      new Request('http://0.0.0.0:3000/api/entries', {
        headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' },
      }),
    ),
  ).toBe(true);
  expect(
    hasSameOrigin(
      new Request('http://0.0.0.0:3000/api/entries', {
        headers: { host: '127.0.0.1:3000', origin: 'https://attacker.example' },
      }),
    ),
  ).toBe(false);
});
