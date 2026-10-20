import Decimal from 'decimal.js';
Decimal.set({ precision: 60, rounding: Decimal.ROUND_HALF_UP });
export { Decimal };
export function formatKrw(value: string) {
  return new Intl.NumberFormat('ko-KR').format(BigInt(new Decimal(value).toFixed(0))) + '원';
}
export function sumMoney(values: string[]): string {
  return values.reduce((sum, v) => sum.plus(v), new Decimal(0)).toFixed(0);
}
