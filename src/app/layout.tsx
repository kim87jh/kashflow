import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
export const metadata: Metadata = {title: 'Kashflow', description: '나의 현금흐름을 한눈에'};
export default function RootLayout({children}:{children:ReactNode}) {
  return <html lang="ko"><body>{children}</body></html>;
}
