'use client';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Store, Which } from '@/lib/views';
import { listOf, searchText, shownRating, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { fold } from '@/lib/fold';
import { siteOf } from '@/lib/parse';
import { weightedPick } from '@/lib/discover';
import type { Item, WatchLog } from '@/lib/types';
import Stars from './Stars';
import { isEditableKey, dialogOpen } from '@/lib/keyboard';
import { useListFilter } from './ListFilter';
import { useSwipeRows, type SwipeAct } from './useSwipeRows';
import './List.css';

type Props = {
  store: Store;
  which: 'later' | 'watching' | 'note' | { filter: string };
  selectedId?: string;
  onOpen(id: string): void;
  /** desktop ↑/↓ navigation: open an item without adding a history entry per arrow */
  onOpenReplace?(id: string): void;
  /** multi-select: ⌘/Ctrl/Shift-click on desktop, long-press on touch; once something is selected, taps toggle */
  selected?: Set<string>;
  onToggle?(id: string): void;
  /** Chọn mode (phone): a tap toggles instead of opening */
  selecting?: boolean;
};

type RowProps = { it: Item; rating: number | null; current: boolean; picked?: boolean; acts: RowActs; meta: string };
type RowActs = { click(e: React.MouseEvent, id: string): void; down(id: string): void; up(): void; swipe(id: string, act: SwipeAct): void };

/** One row. Memoized: opening an item or picking one re-renders two rows, not the whole 700-row list. */
const Row = memo(function Row({ it, rating, current, picked, acts, meta }: RowProps) {
  const dead = it.kind === 'watch' && it.linkState === 'dead';
  return (
    <div className="sw" data-sw={it.id}>
    <div className="sw-btns">
      {it.kind === 'watch' && it.status !== 'done' && <button type="button" data-act="done" onClick={() => acts.swipe(it.id, 'done')}>Đã xem</button>}
      <button type="button" data-act="del" onClick={() => acts.swipe(it.id, 'del')}>Xoá</button>
    </div>
    <button
      type="button"
      className={'row' + (dead ? ' lst-dead' : '') + (current ? ' current' : '') + (picked ? ' picked' : '')}
      aria-current={current ? 'true' : undefined}
      aria-pressed={picked}
      data-id={it.id}
      onClick={(e) => acts.click(e, it.id)}
      onPointerDown={() => acts.down(it.id)} onPointerUp={acts.up} onPointerLeave={acts.up} onPointerCancel={acts.up}
      onContextMenu={(e) => { if (picked !== undefined) e.preventDefault(); }}
    >
      <span className="t">{titleOf(it)}</span>
      {meta && <span className="why">{meta}</span>}
      <Stars value={rating} />
    </button>
    </div>
  );
});

/** dim right-hand hint, like Liên quan: first person · site name */
const rowMeta = (it: Item, s: Store) => [s.people.get(it.people[0])?.name, it.url ? siteOf(it.url).name : null].filter(Boolean).join(' · ');

const sameWhich = (a: Props['which'], b: Props['which']) => (typeof a === 'string' || typeof b === 'string' ? a === b : a.filter === b.filter);

/** Memoized on its props (callbacks from App are stable): the hidden list behind Home/Detail no longer re-renders on every tap. */
export default memo(List, (a, b) => a.store === b.store && sameWhich(a.which, b.which) && a.selectedId === b.selectedId
  && a.onOpen === b.onOpen && a.onOpenReplace === b.onOpenReplace && a.selected === b.selected && a.onToggle === b.onToggle && a.selecting === b.selecting);

function List({ store, which, selectedId, onOpen, onOpenReplace, selected, onToggle, selecting }: Props) {
  const press = useRef<{ t?: ReturnType<typeof setTimeout>; fired?: boolean }>({});
  const startPress = (id: string) => {
    if (!onToggle) return;
    press.current.fired = false;
    press.current.t = setTimeout(() => { press.current.fired = true; onToggle(id); }, 450);
  };
  const endPress = () => clearTimeout(press.current.t);
  const click = (e: React.MouseEvent, id: string) => {
    if (press.current.fired) { press.current.fired = false; return; } // the long-press already toggled
    if (onToggle && (selecting || e.metaKey || e.ctrlKey || e.shiftKey || (selected && selected.size > 0))) onToggle(id);
    else onOpen(id);
  };
  // row handlers stay the same functions across renders (Row is memoized); they read the latest props through a ref
  const rowsRef = useRef<HTMLDivElement>(null);
  const swipe = useSwipeRows(rowsRef, !selecting && !(selected && selected.size > 0), (id) => store.items.find((i) => i.id === id), () => endPress());
  const latest = useRef({ click, startPress, endPress, swipe });
  latest.current = { click, startPress, endPress, swipe };
  const acts = useMemo<RowActs>(() => ({
    click: (e, id) => latest.current.click(e, id), down: (id) => latest.current.startPress(id), up: () => latest.current.endPress(), swipe: (id, a) => latest.current.swipe(id, a),
  }), []);
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q); // typing stays instant; the 700-row filter runs at lower priority

  const mode = useMode();
  const whichKey = typeof which === 'string' ? which : 'f:' + which.filter; // a filter's object is re-parsed from the hash on every route
  const base = useMemo(() => listOf(store, visible, which as Which), [store, whichKey, mode]);
  // searchText per row, built once per store change instead of on every keystroke
  const hay = useMemo(() => new Map(base.map((it) => [it.id, searchText(it, store)])), [base, store]);
  // shared ≡ filter (format chips when this list shows them, tag chips + regroup)
  const { button: filterButton, panel: filterPanel, keep: keepFilter, active } = useListFilter(base, store, { formats: which !== 'note' });
  const ratings = useMemo(() => {
    const byItem = new Map<string, WatchLog[]>();
    for (const l of store.logs) { const a = byItem.get(l.itemId); if (a) a.push(l); else byItem.set(l.itemId, [l]); }
    return new Map(base.map((it) => [it.id, shownRating(it, byItem.get(it.id) ?? [])]));
  }, [base, store.logs]);
  const rows = useMemo(() => {
    const n = fold(dq.trim());
    return base.filter((it) => {
      if (n && !hay.get(it.id)!.includes(n)) return false;
      if (!keepFilter(it)) return false;
      return true;
    });
  }, [base, hay, dq, keepFilter]);

  // keyboard navigation on desktop (≥ 900px): ↑/↓ opens prev/next row in Detail via replace history
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!matchMedia('(min-width: 900px)').matches) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (dialogOpen()) return;
      if (isEditableKey(e)) return;
      if (selecting) return; // respect multi-select mode
      const idx = rows.findIndex((it) => it.id === selectedId);
      let next: number;
      if (e.key === 'ArrowDown') {
        next = idx < 0 ? 0 : Math.min(idx + 1, rows.length - 1);
      } else {
        next = idx < 0 ? rows.length - 1 : Math.max(idx - 1, 0);
      }
      if (next === idx || next < 0 || next >= rows.length) return;
      e.preventDefault();
      onOpenReplace!(rows[next].id);
      // scroll the newly active row into view after route update
      setTimeout(() => {
        const container = rowsRef.current;
        const el = container?.querySelector<HTMLButtonElement>(`[data-id="${rows[next].id}"]`);
        if (el) el.scrollIntoView({ block: 'nearest' });
      }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, selectedId, onOpenReplace, selecting]);

  const diceRef = useRef<Item | null>(null);
  const roll = () => {
    const pick = weightedPick(rows, diceRef.current ?? undefined);
    if (!pick) return;
    diceRef.current = pick;
    onOpen(pick.id);
  };
  return (
    <div className="lst">
      <div className="lst-top">
        <input className="lst-search" type="search" placeholder="Tìm" aria-label="Tìm trong danh sách" autoComplete="off"
          value={q} onChange={(e) => setQ(e.target.value)} />
        {filterButton}
        {rows.length >= 2 && (
          <button type="button" className="icon lst-dice" aria-label="🎲" onClick={roll}>
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="3" width="14" height="14" rx="3" />
              <circle cx="7" cy="7" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="13" cy="7" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="7" cy="13" r="1.2" fill="currentColor" stroke="none" />
              <circle cx="13" cy="13" r="1.2" fill="currentColor" stroke="none" />
            </svg>
          </button>
        )}
      </div>
      {filterPanel}
      <div className="rows" ref={rowsRef}>
        {rows.map((it) => (
          <Row key={it.id} it={it} meta={rowMeta(it, store)} rating={ratings.get(it.id) ?? null} current={selectedId === it.id}
            picked={selected ? selected.has(it.id) : undefined} acts={acts} />
        ))}
      </div>
      {(q.trim() || active > 0) && rows.length === 0 && <p className="dia-none">Không thấy.</p>}
    </div>
  );
}