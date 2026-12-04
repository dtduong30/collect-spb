// Items opened recently on this device, for the empty Tìm box. Per-viewer convenience: storage may be missing or blocked.
const KEY = 'ap-recent';
const MAX = 8;

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Move `id` to the front, dedupe, keep the newest 8. */
export function pushRecent(id: string): void {
  try { localStorage.setItem(KEY, JSON.stringify([id, ...read().filter((x) => x !== id)].slice(0, MAX))); } catch { /* blocked */ }
}

/** Newest first; [] when storage is missing, blocked or corrupt. */
export const recentIds = (): string[] => read();
