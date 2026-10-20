import 'server-only';
import type { ProviderError } from '../types';
import { providerError, safeProviderError } from '../errors';
export type Provider = 'kis' | 'coingecko' | 'frankfurter' | 'marketaux';
const hosts: Record<Provider, string> = {
  kis: 'openapi.koreainvestment.com',
  coingecko: 'api.coingecko.com',
  frankfurter: 'api.frankfurter.dev',
  marketaux: 'api.marketaux.com',
};
const blocked = new Map<Provider, ProviderError>();
const active = new Map<Provider, number>();
type Waiter = { start: () => void; reject: () => void };
const queues = new Map<Provider, Waiter[]>();
export function resetProviderTransport() {
  blocked.clear();
  active.clear();
  queues.clear();
}
export function blockProvider(provider: Provider, error: ProviderError) {
  if (error.code === 'auth' || error.code === 'rate_limit') blocked.set(provider, error);
}
function checkBlock(provider: Provider) {
  const error = blocked.get(provider);
  if (!error) return;
  if (error.code === 'auth' || Date.parse(error.retryAt ?? '') > Date.now()) throw error;
  blocked.delete(provider);
}
export function parseProviderJson(text: string): unknown {
  return JSON.parse(text, ((_key: string, value: unknown, context: { source?: string }) =>
    typeof value === 'number' ? context.source : value) as (
    key: string,
    value: unknown,
  ) => unknown);
}
function retryAt(headers: Headers) {
  const raw = headers.get('retry-after');
  if (raw && /^\d+(\.\d+)?$/.test(raw))
    return new Date(Date.now() + Number(raw) * 1000).toISOString();
  const date = Date.parse(raw ?? '');
  return new Date(
    Number.isFinite(date) && date > Date.now() ? date : Date.now() + 60000,
  ).toISOString();
}
async function acquire(provider: Provider, signal: AbortSignal): Promise<() => void> {
  if (signal.aborted) throw providerError('network');
  await new Promise<void>((resolve, reject) => {
    const queue = queues.get(provider) ?? [];
    queues.set(provider, queue);
    const onAbort = () => {
      const index = queue.indexOf(waiter);
      if (index >= 0) queue.splice(index, 1);
      reject(providerError('network'));
    };
    const waiter: Waiter = {
      start: () => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          reject(providerError('network'));
          return;
        }
        active.set(provider, (active.get(provider) ?? 0) + 1);
        resolve();
      },
      reject: onAbort,
    };
    if ((active.get(provider) ?? 0) < 2) waiter.start();
    else {
      queue.push(waiter);
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
  return () => {
    active.set(provider, Math.max(0, (active.get(provider) ?? 1) - 1));
    const queue = queues.get(provider);
    while (queue?.length && (active.get(provider) ?? 0) < 2) queue.shift()!.start();
  };
}
export async function fetchProviderJson(
  provider: Provider,
  url: string | URL,
  init: RequestInit = {},
  signal?: AbortSignal,
): Promise<unknown> {
  checkBlock(provider);
  const destination = new URL(url);
  if (destination.protocol !== 'https:' || destination.hostname !== hosts[provider])
    throw providerError('unsupported');
  const controller = new AbortController(),
    relay = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', relay, { once: true });
  const timer = setTimeout(() => controller.abort(), 8000);
  let release: (() => void) | undefined;
  try {
    release = await acquire(provider, controller.signal);
    checkBlock(provider);
    const response = await fetch(destination, {
      ...init,
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      const error =
        response.status === 401
          ? providerError('auth')
          : response.status === 429
            ? providerError('rate_limit', undefined, retryAt(response.headers))
            : providerError('network');
      blockProvider(provider, error);
      throw error;
    }
    try {
      return parseProviderJson(await response.text());
    } catch {
      throw providerError('malformed');
    }
  } catch (error) {
    throw safeProviderError(error);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', relay);
    release?.();
  }
}
