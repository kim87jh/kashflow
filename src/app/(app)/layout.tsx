import { redirect } from 'next/navigation';
import { getSessionContext } from '@/lib/auth';
import { AppShell } from '@/components/app-shell';
import type { ReactNode } from 'react';
export default async function Layout({ children }: { children: ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect('/login');
  return <AppShell userId={ctx.userId}>{children}</AppShell>;
}
