'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  ArrowLeftRight,
  CalendarDays,
  Landmark,
  ChartNoAxesCombined,
  Plus,
  LogOut,
  Heart,
  HandCoins,
  CreditCard,
  PiggyBank,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { Logo } from './logo';
import { browserClient } from '@/lib/supabase/browser';
import { LedgerProvider, useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { QuickExpenseDialog } from '@/modules/ledger/ui/quick-expense-dialog';
import type { SavedEntry, Transaction } from '@/modules/ledger/types';
import { useMutation } from '@/lib/client-request';
const links = [
  { href: '/', label: '대시보드', short: '홈', icon: LayoutDashboard },
  { href: '/transactions', label: '지출', short: '지출', icon: ArrowLeftRight },
  { href: '/budgets', label: '예산', short: '예산', icon: PiggyBank },
  { href: '/subscriptions', label: '구독 · 일정', short: '구독', icon: CalendarDays },
  { href: '/debts', label: '부채 · 할부', short: '부채·할부', icon: Landmark },
  { href: '/accounts', label: '계좌 · 카드', short: '카드', icon: CreditCard },
  { href: '/income', label: '수입', short: '수입', icon: HandCoins },
  { href: '/investments', label: '투자 자산', short: '투자', icon: ChartNoAxesCombined },
  { href: '/wishlist', label: '위시리스트', short: '위시', icon: Heart },
];
const COLLAPSE_KEY = 'kashflow-sidebar-collapsed';
export function AppShell({ children, userId }: { children: ReactNode; userId: string }) {
  return (
    <LedgerProvider userId={userId}>
      <Shell userId={userId}>{children}</Shell>
    </LedgerProvider>
  );
}
function Shell({ children, userId }: { children: ReactNode; userId: string }) {
  const path = usePathname();
  const { data, refresh, clear } = useWorkspace(),
    { run, busy, error } = useMutation();
  const [adding, setAdding] = useState(false),
    [undo, setUndo] = useState<Transaction | null>(null),
    [savedMessage, setSavedMessage] = useState('');
  async function saved(result: SavedEntry) {
    await refresh();
    setAdding(false);
    setSavedMessage(result.kind === 'actual' ? '기록을 저장했어요.' : '예정 거래를 등록했어요.');
    setUndo(result.kind === 'actual' ? result.transaction : null);
  }
  function leave() {
    clear();
    document.documentElement.style.visibility = 'hidden';
    window.location.replace('/login');
  }
  async function logout() {
    clear();
    const channel = new BroadcastChannel('kashflow-auth');
    channel.postMessage('logout');
    channel.close();
    try {
      await fetch('/api/auth/logout', { method: 'POST', signal: AbortSignal.timeout(8000) });
    } catch {
      /* Local cookies are cleared even while offline. */
    }
    for (const cookie of document.cookie.split(';')) {
      const name = cookie.split('=')[0].trim();
      if (name.startsWith('sb-')) document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    }
    document.documentElement.style.visibility = 'hidden';
    window.location.replace('/login');
  }
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      /* Storage may be unavailable; the sidebar simply starts open. */
    }
  }, []);
  function toggleSidebar() {
    setCollapsed((value) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, value ? '0' : '1');
      } catch {
        /* Preference is optional. */
      }
      return !value;
    });
  }
  useEffect(() => {
    const channel = new BroadcastChannel('kashflow-auth');
    channel.onmessage = leave;
    const hide = () => {
      document.documentElement.style.visibility = 'hidden';
    };
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clear();
        window.location.reload();
      } else document.documentElement.style.visibility = '';
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    return () => {
      channel.close();
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
    };
  }, [clear]);
  return (
    <div className={collapsed ? 'app-shell collapsed' : 'app-shell'}>
      <aside className="sidebar" aria-label="사이드바">
        <nav aria-label="주 메뉴">
          <div className="personal-card" title="나의 워크스페이스">
            <span className="avatar">나</span>
            <div className="personal-text">
              <strong>나의 워크스페이스</strong>
              <small>PERSONAL ACCOUNT</small>
            </div>
          </div>
          <div className="nav-list">
            {links.map(({ href, label, short, icon: Icon }) => (
              <Link
                className={path === href ? 'nav-item active' : 'nav-item'}
                key={href}
                href={href}
                aria-label={label}
              >
                <Icon size={19} />
                <span className="nav-label">{label}</span>
                <span className="nav-short" aria-hidden="true">
                  {short}
                </span>
                {path === href && <span className="active-dot" />}
              </Link>
            ))}
          </div>
        </nav>
        <div className="sidebar-bottom">
          <Link
            href="/manual"
            aria-label="매뉴얼"
            className={path === '/manual' ? 'nav-item manual-link active' : 'nav-item manual-link'}
          >
            <BookOpen size={19} />
            <span className="nav-label">매뉴얼</span>
          </Link>
          <button className="logout" onClick={logout} aria-label="로그아웃">
            <LogOut size={16} />
            <span className="nav-label">로그아웃</span>
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-brand">
            <button
              type="button"
              className="button icon sidebar-toggle"
              aria-label={collapsed ? '사이드바 펼치기' : '사이드바 접기'}
              aria-expanded={!collapsed}
              onClick={toggleSidebar}
            >
              {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <Link href="/" aria-label="Kashflow 대시보드">
              <Logo />
            </Link>
          </div>
          <div className="topbar-actions">
            <Link href="/manual" className="button icon mobile-logout" aria-label="매뉴얼">
              <BookOpen size={17} />
            </Link>
            <button className="button icon mobile-logout" aria-label="로그아웃" onClick={logout}>
              <LogOut size={17} />
            </button>
            <span className="private-tag">
              <span />
              개인 워크스페이스
            </span>
            <button
              className="button primary compact"
              disabled={!data}
              onClick={() => setAdding(true)}
            >
              <Plus size={17} />
              지출 추가
            </button>
          </div>
        </header>
        <main className="main-content" key={userId}>
          {children}
        </main>
        <footer className="app-footer">
          <span>kashflow — make room for tomorrow.</span>
          <span>나의 돈, 나의 페이스.</span>
        </footer>
      </div>
      {adding && <QuickExpenseDialog onClose={() => setAdding(false)} onSaved={saved} />}{' '}
      {savedMessage && (
        <div className="toast" role="status">
          <span>{error ?? savedMessage}</span>
          {undo && (
            <button
              disabled={busy}
              onClick={async () => {
                if (await run(`/api/entries/${undo.id}`, undefined, undo.version, 'DELETE')) {
                  await refresh();
                  setUndo(null);
                  setSavedMessage('기록을 취소했어요.');
                }
              }}
            >
              실행 취소
            </button>
          )}
          <button aria-label="알림 닫기" onClick={() => setSavedMessage('')}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
