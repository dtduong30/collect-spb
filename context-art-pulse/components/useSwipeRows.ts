import { useEffect, useRef } from 'react';
import { markWatched, remove, setStatus } from '@/lib/actions';
import { deleteLog } from '@/lib/logs';
import type { Item } from '@/lib/types';
import { showUndo } from './UndoToast';

const EDGE = 28;       // App's swipe-back zone: never start a row swipe there
const BTN = 88;        // width of one revealed button
const FULL = 0.6;      // a swipe past 60% of the row marks Đã xem
export type SwipeAct = 'done' | 'del';

/**
 * Phone list rows (prototypes/ap-swipe VERDICT, variant "1 hướng"): swipe left reveals [Đã xem][Xoá], a long swipe
 * marks Đã xem, Xoá needs a tap. Right swipes only rubber-band, so the left-edge swipe-back keeps working.
 * One delegated listener set on the rows container; the row is moved with inline transforms, no React state.
 */
export function useSwipeRows(rowsRef: React.RefObject<HTMLElement | null>, enabled: boolean, find: (id: string) => Item | undefined, cancelPress: () => void) {
  const open = useRef<HTMLElement | null>(null);
  const live = useRef({ enabled, find, cancelPress });
  live.current = { enabled, find, cancelPress };

  const fg = (sw: HTMLElement) => sw.querySelector<HTMLElement>(':scope > .row')!;
  const width = (sw: HTMLElement) => BTN * sw.querySelectorAll('.sw-btns > button').length;
  const snap = (sw: HTMLElement, x: number) => {
    const r = fg(sw);
    r.classList.add('sw-snap');
    r.style.transform = x ? `translateX(${x}px)` : '';
    sw.classList.toggle('open', x !== 0);
    if (!x) { if (open.current === sw) open.current = null; setTimeout(() => { if (!sw.classList.contains('open')) sw.classList.remove('drag'); }, 220); }
  };
  const close = () => { if (open.current) snap(open.current, 0); };

  /** slide the row out, collapse it, then run the action (the store update usually unmounts it) */
  const run = (id: string, act: SwipeAct) => {
    const sw = rowsRef.current?.querySelector<HTMLElement>(`.sw[data-sw="${id}"]`);
    const it = live.current.find(id);
    if (!sw || !it) return;
    open.current = null;
    const r = fg(sw);
    r.classList.add('sw-snap');
    r.style.transform = `translateX(${-sw.offsetWidth}px)`;
    sw.style.height = sw.offsetHeight + 'px';
    void sw.offsetHeight; // commit the start height before collapsing
    sw.classList.add('gone');
    setTimeout(async () => {
      if (act === 'del') showUndo(await remove([id]), 'Đã xoá');
      else {
        const prev = it.status ?? 'later';
        const logId = await markWatched(id);
        showUndo(async () => { if (logId) await deleteLog(logId); await setStatus([id], prev); }, 'Đã xem');
      }
      // a list that still shows the row (a saved filter) gets it back in place
      requestAnimationFrame(() => { sw.classList.remove('gone', 'open', 'drag'); sw.style.height = ''; r.style.transform = ''; r.classList.remove('sw-snap'); });
    }, 200);
  };

  useEffect(() => {
    const root = rowsRef.current;
    if (!root) return;
    const ac = new AbortController();
    let sw: HTMLElement | null = null, x0 = 0, y0 = 0, base = 0, dx = 0, lock: 'x' | 'y' | null = null, pid = -1, swallow = false;

    const down = (e: PointerEvent) => {
      swallow = false;
      if (e.pointerType !== 'touch' || innerWidth >= 900 || !live.current.enabled) return;
      const t = e.target as HTMLElement;
      if (t.closest('.sw-btns')) return; // a revealed button: let its click run
      const hit = t.closest<HTMLElement>('.sw');
      if (open.current && open.current !== hit) { close(); swallow = true; return; } // a tap elsewhere only closes
      if (!hit || e.clientX < EDGE) return;
      sw = hit; pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; lock = null; dx = 0;
      base = open.current === hit ? -width(hit) : 0;
      swallow = open.current === hit; // tapping the open row closes it instead of opening the item
    };
    const move = (e: PointerEvent) => {
      if (!sw || e.pointerId !== pid) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!lock) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
        if (lock === 'y') { sw = null; return; }
        live.current.cancelPress(); // a swipe is not a long-press select
        fg(sw).setPointerCapture(pid);
        fg(sw).classList.remove('sw-snap');
        sw.classList.add('drag');
      }
      dx = base + mx;
      if (dx > 0) dx /= 6; // nothing that way: heavy rubber band
      fg(sw).style.transform = `translateX(${dx}px)`;
    };
    const up = (e: PointerEvent) => {
      if (!sw || e.pointerId !== pid) return;
      const cur = sw; sw = null;
      if (lock !== 'x') { if (swallow) snap(cur, 0); return; }
      swallow = true;
      const id = cur.dataset.sw!;
      const canDone = !!cur.querySelector('[data-act="done"]');
      if (e.type === 'pointerup' && canDone && dx <= -FULL * cur.offsetWidth) return run(id, 'done');
      if (e.type === 'pointerup' && dx < -width(cur) / 2) { if (open.current && open.current !== cur) close(); open.current = cur; snap(cur, -width(cur)); return; }
      snap(cur, 0);
    };
    // the click that ends a swipe (or a closing tap) must not open the item
    const click = (e: MouseEvent) => {
      if (!swallow) return;
      swallow = false;
      if ((e.target as HTMLElement).closest('.sw-btns')) return;
      e.stopPropagation(); e.preventDefault();
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('click', click, true);
    document.addEventListener('pointerdown', (e) => { if (open.current && !root.contains(e.target as Node)) close(); }, { capture: true, signal: ac.signal });
    return () => {
      root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up);
      root.removeEventListener('click', click, true); ac.abort();
    };
  }, []);

  return run;
}
