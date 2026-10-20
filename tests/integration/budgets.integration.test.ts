import { it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { withLocalUsers } from '../support/local-users';
import { setBudget, getBudgets, resetMonthlyBudget } from '@/modules/budgets/server/service';
import type { SessionContext } from '@/lib/auth';
it('예산 규칙은 본인 분류에만 적용되며 override 삭제로 기본 규칙을 복원한다', async () =>
  withLocalUsers(async ({ a, b }) => {
    const category = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '식비', kind: 'expense', favorite: true, archived: false },
    });
    expect(category.error).toBeNull();
    const rule = {
      categoryId: category.data.id,
      cap: '100000',
      scope: 'default',
      effectiveMonth: '2026-10',
    };
    const first = await a.client.rpc('save_entity', {
      p_entity: 'budget_rules',
      p_key: randomUUID(),
      p_input: rule,
    });
    expect(first.error).toBeNull();
    const other = await b.client.rpc('save_entity', {
      p_entity: 'budget_rules',
      p_key: randomUUID(),
      p_input: rule,
    });
    expect(other.error).not.toBeNull();
    expect((await b.client.from('budget_rules').select('*')).data).toEqual([]);
    const override = await a.client.rpc('save_entity', {
      p_entity: 'budget_rules',
      p_key: randomUUID(),
      p_input: { ...rule, scope: 'month', cap: null },
    });
    expect(override.error).toBeNull();
    expect(
      (
        await a.client.rpc('delete_entity', {
          p_entity: 'budget_rules',
          p_id: override.data.id,
          p_key: randomUUID(),
          p_expected_version: override.data.version,
        })
      ).error,
    ).toBeNull();
    expect((await a.client.from('budget_rules').select('cap')).data).toEqual([{ cap: '100000' }]);
  }));
it('기본 한도 이력과 월 예외·명시적 미설정을 서비스에서 재현한다', async () =>
  withLocalUsers(async ({ a }) => {
    const ctx = { userId: a.id, timezone: 'Asia/Seoul', supabase: a.client } as SessionContext;
    const category = await a.client.rpc('save_entity', {
      p_entity: 'categories',
      p_key: randomUUID(),
      p_input: { name: '식비', kind: 'expense', favorite: true, archived: false },
    });
    const categoryId = category.data.id;
    const october = {
        categoryId,
        cap: '100000',
        scope: 'default' as const,
        effectiveMonth: '2026-10',
      },
      meta = { key: randomUUID() };
    await setBudget(ctx, october, meta);
    await setBudget(ctx, october, meta);
    await setBudget(
      ctx,
      { ...october, cap: '150000', effectiveMonth: '2026-11' },
      { key: randomUUID() },
    );
    await setBudget(
      ctx,
      { ...october, cap: '200000', scope: 'month', effectiveMonth: '2026-11' },
      { key: randomUUID() },
    );
    expect((await getBudgets(ctx, '2026-10'))[categoryId].cap).toBe('100000');
    expect((await getBudgets(ctx, '2026-11'))[categoryId].cap).toBe('200000');
    expect((await getBudgets(ctx, '2026-12'))[categoryId].cap).toBe('150000');
    const override = await a.client
      .from('budget_rules')
      .select('version')
      .eq('scope', 'month')
      .single();
    await resetMonthlyBudget(ctx, categoryId, '2026-11', {
      key: randomUUID(),
      expectedVersion: override.data!.version,
    });
    expect((await getBudgets(ctx, '2026-11'))[categoryId].cap).toBe('150000');
    await setBudget(
      ctx,
      { ...october, cap: null, scope: 'month', effectiveMonth: '2026-11' },
      { key: randomUUID() },
    );
    expect((await getBudgets(ctx, '2026-11'))[categoryId].status).toBe('unset');
  }));
