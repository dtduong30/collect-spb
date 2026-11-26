import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'art-pulse', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#14181c', viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
