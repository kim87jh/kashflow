import { describe, it, expect } from 'vitest';
import { summarizeBudget, resolveBudgetCap } from '@/modules/budgets/calculate';
describe('월별 지출 한도', () => {
  it('미설정·0원·도달·초과와 순지출을 구분한다', () => {
    expect(summarizeBudget(null, '1000')).toMatchObject({ status: 'unset', remaining: null });
    expect(summarizeBudget('0', '0')).toMatchObject({ status: 'reached', remaining: '0' });
    expect(summarizeBudget('100000', '120000')).toMatchObject({
      remaining: '-20000',
      over: '20000',
      status: 'over',
    });
    expect(summarizeBudget('100000', '8000').remaining).toBe('92000');
    expect(summarizeBudget('10000', '8000').status).toBe('available');
  });
  it('기본 규칙의 적용 시작 월·월별 override·명시적 미설정을 유지한다', () => {
    const rules = [
      { categoryId: 'food', cap: '100000', effectiveMonth: '2026-10', scope: 'default' as const },
      { categoryId: 'food', cap: '150000', effectiveMonth: '2026-11', scope: 'default' as const },
      { categoryId: 'food', cap: '200000', effectiveMonth: '2026-11', scope: 'month' as const },
      { categoryId: 'food', cap: null, effectiveMonth: '2026-12', scope: 'month' as const },
    ];
    expect(resolveBudgetCap(rules, 'food', '2026-10')).toBe('100000');
    expect(resolveBudgetCap(rules, 'food', '2026-11')).toBe('200000');
    expect(resolveBudgetCap(rules, 'food', '2026-12')).toBeNull();
    expect(resolveBudgetCap(rules, 'food', '2027-01')).toBe('150000');
  });
});
