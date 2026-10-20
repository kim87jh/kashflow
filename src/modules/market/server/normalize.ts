import 'server-only';
import { Decimal } from '@/modules/ledger/money';
import { providerError } from '../errors';
const D = Decimal.clone({ precision: 120 });
export function decimal(
  value: unknown,
  {
    positive = false,
    signed = false,
    maxPlaces = 12,
  }: { positive?: boolean; signed?: boolean; maxPlaces?: number } = {},
): string {
  if (
    typeof value !== 'string' ||
    value.length > 120 ||
    !/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(value)
  )
    throw providerError('malformed');
  const number = new D(value);
  if (!number.isFinite() || (!signed && number.isNegative()) || (positive && number.lte(0)))
    throw providerError('malformed');
  if (number.abs().gte('1e26') || number.decimalPlaces() > maxPlaces || number.sd() > 38)
    throw providerError('unsupported', '제공된 시세의 금액 또는 소수점 범위를 지원하지 않습니다.');
  return number.toFixed();
}
export function objectRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw providerError('malformed');
  return value as Record<string, unknown>;
}
export function optionalDecimal(value: unknown): string | null {
  return value === undefined || value === null || value === ''
    ? null
    : decimal(value, { signed: true, maxPlaces: 18 });
}
export function signedChange(value: unknown, sign: unknown) {
  const text = optionalDecimal(value);
  if (text === null) return null;
  const number = new D(text);
  return ['4', '5'].includes(String(sign))
    ? number.abs().neg().toFixed()
    : ['1', '2'].includes(String(sign))
      ? number.abs().toFixed()
      : number.toFixed();
}
