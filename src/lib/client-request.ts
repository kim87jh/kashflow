'use client';
import { useRef, useState } from 'react';
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
  } catch {
    throw new RequestError('연결을 확인하고 다시 저장해 주세요. 입력 내용은 유지됩니다.', 0);
  }
  if (response.status === 401) {
    window.location.replace('/login');
    throw new RequestError('다시 로그인해 주세요.', 401);
  }
  const body = await response.json();
  if (!response.ok)
    throw new RequestError(body.message ?? '요청을 처리하지 못했습니다.', response.status);
  return body as T;
}
export function useMutation() {
  const inFlight = useRef(false),
    receipt = useRef<{ body: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  async function run<T>(
    url: string,
    input: unknown,
    expectedVersion?: number,
    method = 'POST',
  ): Promise<T | undefined> {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const body = JSON.stringify({ url, input, expectedVersion, method });
    if (receipt.current?.body !== body) receipt.current = { body, key: crypto.randomUUID() };
    try {
      return await requestJson<T>(url, {
        method,
        body: JSON.stringify({ input, meta: { key: receipt.current.key, expectedVersion } }),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.');
      return undefined;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error };
}
