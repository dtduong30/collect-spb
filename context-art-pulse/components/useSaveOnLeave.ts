'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Hook to save field values when the component unmounts or the page becomes hidden.
 * `save` reads current values from its captured refs and only writes if the value differs
 * from the stored one (same comparison blur handlers use). The `save` fn itself must track
 * the last DOM value saved (e.g. via its own ref) to prevent double-saving the same unchanged value
 * when blur already saved and then unmount/hidden/pagehide fires.
 */
export function useSaveOnLeave(save: () => void) {
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') saveRef.current(); };
    const onPageHide = () => saveRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);
  // unmount: a layout cleanup runs before React detaches the children's refs (a passive one sees null refs)
  useLayoutEffect(() => () => saveRef.current(), []);
}
