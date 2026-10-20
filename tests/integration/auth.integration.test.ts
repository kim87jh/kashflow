import { describe, it, expect } from 'vitest';
import { withLocalUsers } from '../support/local-users';
describe('개인 프로필', () => {
  it('가입 시 생성되고 다른 사용자에게 노출되지 않는다', async () => {
    await withLocalUsers(async ({ a, b }) => {
      const own = await a.client.from('profiles').select('*');
      expect(own.error).toBeNull();
      expect(own.data).toEqual([expect.objectContaining({ id: a.id, timezone: 'Asia/Seoul' })]);
      const other = await b.client.from('profiles').select('*').eq('id', a.id);
      expect(other.data).toEqual([]);
    });
  });
});
