import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'art-pulse', robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body style={{ margin: 0, background: '#14181c', color: '#e6e8ea', font: '16px system-ui, -apple-system, sans-serif' }}>{children}</body>
    </html>
  );
}
