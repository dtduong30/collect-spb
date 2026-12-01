import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';

export const metadata: Metadata = {
  title: 'art-pulse', robots: { index: false, follow: false },
  icons: { apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'art-pulse', statusBarStyle: 'black' },
};
export const viewport: Viewport = { colorScheme: 'dark', themeColor: '#14181c', viewportFit: 'cover' };

// Vendored Sakuga VFX elements (public/sakuga-vfx, MIT): plain scripts, each registers one custom element.
const SAKUGA = ['button', 'tabs', 'input'];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>
        {children}
        {SAKUGA.map((n) => <Script key={n} src={`/sakuga-vfx/${n}.js`} strategy="afterInteractive" />)}
      </body>
    </html>
  );
}
