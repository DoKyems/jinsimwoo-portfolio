import type { Metadata } from 'next';
import './globals.css';
import './brand-pack.css';
import './font-pack.css';
import './jinsimwoo-ui.css';
import './dialog-pack.css';
import './scroll-pack.css';
import '../features/workforce/employment.css';
import './ios-glass.css';
import { accentStyles, themeBoot } from '@/domain/platform/theme.mjs';
export const metadata: Metadata = {
  title: '진심우',
  description: '출근 관리와 테이블 교체 배정',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: '진심우' },
  icons: { icon: '/icon-192.png', apple: '/icon-192.png' },
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko" data-accent="black" suppressHydrationWarning>
      <head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#ffffff" suppressHydrationWarning />
        <style dangerouslySetInnerHTML={{ __html: accentStyles }} />
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
