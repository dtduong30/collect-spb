'use client';
import { useEffect } from 'react';
import { syncNow } from '@/lib/sync-client';

/** Nothing the user would lose: no dialog open, not typing. Data is in IndexedDB; unlock survives (lib/mode sessionStorage). */
const safeToReload = () => {
  const a = document.activeElement;
  return !document.querySelector('dialog[open]')
    && !(a instanceof HTMLElement && a.matches('input, textarea, [contenteditable], sakuga-input'));
};

/**
 * Registers /sw.js (production only, so dev is never cached) and runs syncNow when Background Sync fires.
 * After a deploy the new worker takes over (skipWaiting + claim); the page then reloads itself onto the new build at
 * the first safe moment. A PWA resumed from the home screen does not navigate, so check for a new worker on resume.
 */
export default function RegisterSW() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const sw = navigator.serviceWorker;
    if (process.env.NODE_ENV !== 'production') {
      // a worker left by a production run on this origin serves stale dev chunks cache-first: drop it and its caches
      sw.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister())).catch(() => {});
      globalThis.caches?.keys().then((ks) => ks.forEach((k) => void caches.delete(k))).catch(() => {}); // absent on plain-http LAN
      return;
    }
    const reg = sw.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined); // update checks skip the HTTP cache, sw-manifest.js too
    let hadController = !!sw.controller; // the very first install also fires controllerchange: not an update
    let pending = false;
    const tryReload = () => { if (pending && safeToReload()) location.reload(); };
    const onController = () => { if (!hadController) { hadController = true; return; } pending = true; tryReload(); };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void reg.then((r) => r?.update()).catch(() => {});
      tryReload();
    };
    const onMsg = (e: MessageEvent) => { if (e.data === 'sync') syncNow().catch(() => {}); };
    sw.addEventListener('controllerchange', onController);
    sw.addEventListener('message', onMsg);
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('focusout', tryReload); // finished typing
    document.addEventListener('close', tryReload, true); // a dialog closed (close does not bubble)
    return () => {
      sw.removeEventListener('controllerchange', onController);
      sw.removeEventListener('message', onMsg);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('focusout', tryReload);
      document.removeEventListener('close', tryReload, true);
    };
  }, []);
  return null;
}
