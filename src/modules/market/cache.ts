import 'server-only';
import type { ProviderError } from './types';
import { providerError, safeProviderError } from './errors';
type Entry = {
  value: unknown;
  hasValue: boolean;
  expires: number;
  error: ProviderError | null;
  blockedUntil: number;
  pending: Promise<Cached<unknown>> | null;
};
type Cached<T> = { value: T | null; error: ProviderError | null; stale: boolean };
const entries = new Map<string, Entry>(),
  limit = 1000;
export function clearMarketCache() {
  entries.clear();
}
export function marketCacheSize() {
  return entries.size;
}
function touch(key: string, entry: Entry) {
  entries.delete(key);
  entries.set(key, entry);
}
export async function getOrLoad<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  now: Date,
): Promise<Cached<T>> {
  const time = now.getTime();
  let entry = entries.get(key);
  if (entry) {
    touch(key, entry);
    if (entry.pending) return entry.pending as Promise<Cached<T>>;
    if (entry.error && time < entry.blockedUntil)
      return {
        value: entry.hasValue ? (entry.value as T) : null,
        error: entry.error,
        stale: entry.hasValue,
      };
    if (entry.hasValue && time < entry.expires)
      return { value: entry.value as T, error: null, stale: false };
  } else {
    if (entries.size >= limit) {
      const victim = Array.from(entries).find(([, e]) => !e.pending);
      if (victim) entries.delete(victim[0]);
      else
        return {
          value: null,
          error: providerError(
            'rate_limit',
            '조회 요청을 처리하고 있습니다. 잠시 후 다시 시도해 주세요.',
            new Date(time + 1000).toISOString(),
          ),
          stale: false,
        };
    }
    entry = {
      value: null,
      hasValue: false,
      expires: 0,
      error: null,
      blockedUntil: 0,
      pending: null,
    };
    entries.set(key, entry);
  }
  const target = entry;
  const pending = (async (): Promise<Cached<T>> => {
    try {
      const value = await Promise.resolve().then(load);
      target.value = value;
      target.hasValue = true;
      target.expires = time + ttlMs;
      target.error = null;
      target.blockedUntil = 0;
      return { value, error: null, stale: false };
    } catch (caught) {
      const error = safeProviderError(caught);
      target.error = error;
      target.blockedUntil = ['auth', 'missing_config'].includes(error.code)
        ? Infinity
        : error.code === 'rate_limit'
          ? Math.max(time + 1000, Date.parse(error.retryAt ?? '') || time + 60000)
          : time + 15000;
      return { value: target.hasValue ? (target.value as T) : null, error, stale: target.hasValue };
    } finally {
      target.pending = null;
    }
  })();
  target.pending = pending;
  return pending;
}
