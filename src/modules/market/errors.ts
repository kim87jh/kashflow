import type { ProviderError } from './types';
const messages: Record<ProviderError['code'], string> = {
  missing_config: '제공처 연결 설정이 필요합니다.',
  auth: '제공처 인증을 확인해 주세요. 설정을 수정한 뒤 앱을 다시 시작해 주세요.',
  rate_limit: '제공처 호출 한도에 도달했습니다. 표시된 시각 이후 다시 조회해 주세요.',
  network: '제공처에 연결하지 못했습니다. 잠시 후 다시 조회해 주세요.',
  unsupported: '이 종목이나 시세 형식은 현재 지원되지 않습니다.',
  malformed: '제공처 응답을 확인할 수 없습니다. 잠시 후 다시 조회해 주세요.',
};
export function providerError(
  code: ProviderError['code'],
  message = messages[code],
  retryAt: string | null = null,
): ProviderError {
  return { code, message, retryAt };
}
export function safeProviderError(
  error: unknown,
  fallback: ProviderError['code'] = 'network',
): ProviderError {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string' &&
    Object.hasOwn(messages, error.code) &&
    'message' in error &&
    typeof error.message === 'string'
  )
    return error as ProviderError;
  return providerError(fallback);
}
