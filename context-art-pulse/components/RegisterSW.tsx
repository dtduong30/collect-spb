'use client';
import { useEffect } from 'react';
import { syncNow } from '@/lib/sync-client';

/** Registers /sw.js (production only, so dev is never cached) and runs syncNow when Background Sync fires. */
export default function RegisterSW() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    const onMsg = (e: MessageEvent) => { if (e.data === 'sync') syncNow().catch(() => {}); };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);
  return null;
}
