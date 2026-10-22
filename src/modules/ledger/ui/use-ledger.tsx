'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { browserClient } from '@/lib/supabase/browser';
import { subscribeUserChanges } from '@/lib/supabase/subscribe';
import { requestJson } from '@/lib/client-request';
import type { LedgerSnapshot, Month } from '../types';
import { calculateLedger } from '../calculate';
export type Workspace = LedgerSnapshot & { today: string; [key: string]: unknown };
const Context = createContext<{
  data: Workspace | null;
  error: string | null;
  refresh: () => Promise<void>;
  clear: () => void;
} | null>(null);
export function LedgerProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [locked, setLocked] = useState(false);
  const [data, setData] = useState<Workspace | null>(null),
    [error, setError] = useState<string | null>(null),
    sequence = useRef(0);
  const clear = useCallback(() => {
    ++sequence.current;
    setData(null);
    setError(null);
    setLocked(true);
  }, []);
  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const next = await requestJson<Workspace>('/api/workspace');
      if (seq === sequence.current) {
        setData(next);
        setError(null);
      }
    } catch (e) {
      if (seq === sequence.current)
        setError(e instanceof Error ? e.message : '자료를 불러오지 못했습니다.');
    }
  }, []);
  useEffect(() => {
    void refresh();
    const unsubscribe = subscribeUserChanges(browserClient(), userId, () => void refresh());
    const focus = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = setInterval(focus, 30000);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      ++sequence.current;
      unsubscribe();
      clearInterval(timer);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [userId, refresh]);
  return (
    <Context value={{ data, error, refresh, clear }}>
      {locked ? (
        <main className="empty" role="status">
          세션을 종료하고 있어요…
        </main>
      ) : (
        children
      )}
    </Context>
  );
}
export function useWorkspace() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('Workspace provider is missing');
  return ctx;
}
export function useLedger(month: Month) {
  const { data, error, refresh } = useWorkspace();
  const snapshot = useMemo(
    () =>
      data
        ? {
            ...data,
            totals: calculateLedger(
              data.accounts,
              data.transactions,
              data.today,
              month,
              data.paymentMethods ?? [],
            ),
          }
        : null,
    [data, month],
  );
  return { snapshot, error, refresh };
}
