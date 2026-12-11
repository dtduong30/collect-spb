import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';

// iOS ignores the manifest for launch screens: one image per iPhone CSS size x DPR (portrait), from scripts/gen-icons.mjs.
const SPLASH: [number, number, number][] = [[440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2]];

export const metadata: Metadata = {
  metadataBase: new URL('https://sm-art-pulse.vercel.app'),
  title: 'art-pulse', description: 'Sẽ xem · Đã xem · Tìm lại', robots: { index: false, follow: false },
  icons: {
    icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }],
    apple: '/icons/apple-touch-icon.png',
  },
  openGraph: { title: 'art-pulse', description: 'Sẽ xem · Đã xem · Tìm lại', images: [{ url: '/icons/og.png', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image' },
  appleWebApp: {
    capable: true, title: 'art-pulse', statusBarStyle: 'black',
    startupImage: SPLASH.map(([w, h, r]) => ({
      url: `/icons/splash-${w * r}x${h * r}.png`,
      media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
    })),
  },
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
