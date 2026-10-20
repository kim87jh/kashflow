import 'server-only';
import { providerError } from '../errors';
export function kisConfig() {
  const key = process.env.KIS_APP_KEY,
    secret = process.env.KIS_APP_SECRET;
  if (!key?.trim() || !secret?.trim())
    throw providerError('missing_config', '한국투자증권 연결 설정이 필요합니다.');
  return { key, secret };
}
export function coingeckoConfig() {
  const key = process.env.COINGECKO_DEMO_API_KEY;
  if (!key?.trim()) throw providerError('missing_config', 'CoinGecko 연결 설정이 필요합니다.');
  return { key };
}
