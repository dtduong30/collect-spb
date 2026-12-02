/** True when the event path (composedPath) contains an editable element. */
export function pathIsEditable(path: EventTarget[]): boolean {
  const isEditable = (t: EventTarget): boolean => {
    const el = t as HTMLElement | null;
    if (!el || !el.tagName) return false;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return true;
    if (el.isContentEditable) return true;
    return el.tagName === 'SAKUGA-INPUT'; // its real <input> sits in a shadow root
  };
  for (const t of path) if (isEditable(t)) return true;
  return false;
}

/** Build the event target chain: composedPath() when available, else ancestor walk from e.target. */
export function keyPath(e: { composedPath?: () => EventTarget[]; target?: EventTarget | null }): EventTarget[] {
  if (typeof e.composedPath === 'function') {
    const p = e.composedPath();
    if (Array.isArray(p)) return p;
  }
  const t = e.target ?? null;
  if (!t) return [];
  const path: EventTarget[] = [t];
  let el = (t as HTMLElement).parentElement;
  while (el) { path.push(el); el = el.parentElement; }
  return path;
}

/** True when the key event landed in an editable field (incl. SAKUGA-INPUT shadow DOM via composedPath). */
export function isEditableKey(e: { key: string; composedPath?: () => EventTarget[]; target?: EventTarget | null }): boolean {
  return pathIsEditable(keyPath(e));
}

/** True when any <dialog> is open — Thêm, palette, sheets. */
export function dialogOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return !!document.querySelector('dialog[open]');
}

/** True when the PIN pad (.scrim / .pin) is mounted — Lock component is showing. */
export function pinOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return !!document.querySelector('.scrim');
}