import { it, expect } from 'vitest';
import { historyWithGaps, decimalText } from '@/modules/investments/format';
it('누락 날짜는 null로 두고 음수 소수점의 부호를 유지한다', () => {
  expect(
    historyWithGaps([
      { date: '2026-10-18', totalKrw: '100' },
      { date: '2026-10-20', totalKrw: '120' },
    ]),
  ).toEqual([
    { date: '2026-10-18', totalKrw: '100' },
    { date: '2026-10-19', totalKrw: null },
    { date: '2026-10-20', totalKrw: '120' },
  ]);
  expect(decimalText('-0.0001')).toBe('-0.0001');
});
