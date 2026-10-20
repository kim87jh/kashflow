import 'server-only';
import { kisConfig } from './config';
import { fetchProviderJson } from './transport';
import { objectRecord } from './normalize';
import { providerError } from '../errors';
let current: { value: string; expires: number } | null = null,
  pending: Promise<string> | null = null;
export function resetKisToken() {
  current = null;
  pending = null;
}
export async function getKisToken(now: Date): Promise<string> {
  const config = kisConfig();
  if (current && current.expires - now.getTime() > 600000) return current.value;
  if (pending) return pending;
  pending = (async () => {
    try {
      const raw = objectRecord(
        await fetchProviderJson('kis', 'https://openapi.koreainvestment.com:9443/oauth2/tokenP', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            grant_type: 'client_credentials',
            appkey: config.key,
            appsecret: config.secret,
          }),
        }),
      );
      if (
        typeof raw.access_token !== 'string' ||
        !raw.access_token ||
        raw.access_token.length > 8192
      )
        throw providerError('malformed');
      const seconds =
        typeof raw.expires_in === 'string' && /^\d+$/.test(raw.expires_in)
          ? Number(raw.expires_in)
          : null;
      const absolute =
        typeof raw.access_token_token_expired === 'string'
          ? Date.parse(raw.access_token_token_expired.replace(' ', 'T') + '+09:00')
          : NaN;
      const expires =
        seconds !== null && seconds > 600 && seconds <= 2678400
          ? now.getTime() + seconds * 1000
          : absolute;
      if (!Number.isFinite(expires) || expires - now.getTime() <= 600000)
        throw providerError('malformed');
      current = { value: raw.access_token, expires };
      return current.value;
    } finally {
      pending = null;
    }
  })();
  return pending;
}
