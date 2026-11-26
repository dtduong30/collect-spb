import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'art-pulse', robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
