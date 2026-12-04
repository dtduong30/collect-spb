'use client';

import { useCallback, useEffect, useState } from 'react';
import './ItemMenu.css'; // .im-toast

type Pending = { id: number; undo: () => Promise<void>; msg: string; timer?: ReturnType<typeof setTimeout> };

let pending: Pending | null = null;
let idCounter = 0;

const listeners = new Set<(p: Pending | null) => void>();

const DEFAULT_MSG = 'Đã xoá';

export function showUndo(undo: () => Promise<void>, msg?: string): void {
  if (pending) {
    // cancel previous undo
    if (pending.timer) clearTimeout(pending.timer);
    pending = null;
    listeners.forEach((fn) => fn(null));
  }
  const id = ++idCounter;
  const timer = setTimeout(() => {
    if (pending && pending.id === id) { pending = null; listeners.forEach((fn) => fn(null)); }
  }, 5000);
  pending = { id, undo, msg: msg ?? DEFAULT_MSG, timer };
  listeners.forEach((fn) => fn(pending));
}

export default function UndoToast() {
  const [p, setP] = useState<Pending | null>(null);

  useEffect(() => {
    listeners.add(setP);
    setP(pending);
    return () => { listeners.delete(setP); };
  }, []);

  const doUndo = useCallback(async () => {
    const cur = p;
    if (!cur) return;
    if (cur.timer) clearTimeout(cur.timer);
    pending = null;
    setP(null);
    await cur.undo();
  }, [p]);

  if (!p) return null;

  return (
    <div className="im-toast" role="status">
      <span>{p.msg}</span>
      <button type="button" onClick={doUndo}>Hoàn tác</button>
    </div>
  );
}
