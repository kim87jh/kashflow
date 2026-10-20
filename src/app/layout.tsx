import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { PwaRegister } from '@/components/pwa-register';
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#176b4b',
};
export const metadata: Metadata = {
  title: 'Kashflow',
  description: '나의 현금흐름을 한눈에',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Kashflow' },
  icons: { apple: '/icons/icon-192.png' },
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
