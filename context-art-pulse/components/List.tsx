'use client';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Store, Which } from '@/lib/views';
import { listOf, shownRating, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { fold } from '@/lib/fold';
import { weightedPick } from '@/lib/discover';
import type { Item, Format, TagGroup, WatchLog } from '@/lib/types';
import Stars from './Stars';
import { GROUPS, GROUP_NAME, groupOf } from '@/lib/tagGroup';
import { setTagGroup } from '@/lib/actions';
import { isEditableKey, dialogOpen } from '@/lib/keyboard';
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

const FORMATS: (Format | 'all')[] = ['all', 'film', 'series', 'clip', 'playlist', 'folder'];
const FORMAT_NAME: Record<Format | 'all', string> = { all: 'Tất cả', film: 'Phim lẻ', series: 'Phim bộ', clip: 'Clip', playlist: 'Playlist', folder: 'Thư mục' };

type RowActs = { click(e: React.MouseEvent, id: string): void; down(id: string): void; up(): void };
type RowProps = { it: Item; rating: number | null; current: boolean; picked?: boolean; acts: RowActs };

/** One row. Memoized: opening an item or picking one re-renders two rows, not the whole 700-row list. */
const Row = memo(function Row({ it, rating, current, picked, acts }: RowProps) {
  const dead = it.kind === 'watch' && it.linkState === 'dead';
  return (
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
      <Stars value={rating} />
    </button>
  );
});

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
  const latest = useRef({ click, startPress, endPress });
  latest.current = { click, startPress, endPress };
  const acts = useMemo<RowActs>(() => ({
    click: (e, id) => latest.current.click(e, id), down: (id) => latest.current.startPress(id), up: () => latest.current.endPress(),
  }), []);
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q); // typing stays instant; the 700-row filter runs at lower priority
  const [filterOpen, setFilterOpen] = useState(false);
  const [selFormat, setSelFormat] = useState<Format | null>(null);
  const [selTags, setSelTags] = useState<string[]>([]);

  const mode = useMode();
  const whichKey = typeof which === 'string' ? which : 'f:' + which.filter; // a filter's object is re-parsed from the hash on every route
  const base = useMemo(() => listOf(store, visible, which as Which), [store, whichKey, mode]);
  // folded title + tag names + people names per row, built once per store change instead of on every keystroke
  const hay = useMemo(() => new Map(base.map((it) => [it.id, fold([titleOf(it),
    ...it.tags.map((t) => store.tags.get(t)?.name ?? t), ...it.people.map((p) => store.people.get(p)?.name ?? '')].join('\n'))])), [base, store]);
  const ratings = useMemo(() => {
    const byItem = new Map<string, WatchLog[]>();
    for (const l of store.logs) { const a = byItem.get(l.itemId); if (a) a.push(l); else byItem.set(l.itemId, [l]); }
    return new Map(base.map((it) => [it.id, shownRating(it, byItem.get(it.id) ?? [])]));
  }, [base, store.logs]);
  const rows = useMemo(() => {
    const n = fold(dq.trim());
    return base.filter((it) => {
      if (n && !hay.get(it.id)!.includes(n)) return false;
      if (selFormat && it.format !== selFormat) return false;
      if (selTags.length && !selTags.every((t) => it.tags.includes(t))) return false;
      return true;
    });
  }, [base, hay, dq, selFormat, selTags]);

  // keyboard navigation on desktop (≥ 900px): ↑/↓ opens prev/next row in Detail via replace history
  const rowsRef = useRef<HTMLDivElement>(null);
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

  // tags of this list, most used first (ties alphabetical)
  const allTags = useMemo(() => {
    const n = new Map<string, number>();
    for (const it of base) for (const t of it.tags) n.set(t, (n.get(t) ?? 0) + 1);
    const name = (t: string) => store.tags.get(t)?.name ?? t;
    return [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || fold(name(a)).localeCompare(fold(name(b))));
  }, [base, store]);
  // one row per group; each row shows its most used tags (picked ones first) until "+N" opens it
  const [opened, setOpened] = useState<Set<TagGroup>>(new Set());
  const [regroup, setRegroup] = useState<string | null>(null);
  const TOP = 6;
  const byGroup = GROUPS.map((g) => {
    const all = allTags.filter((t) => { const tag = store.tags.get(t); return tag ? groupOf(tag) === g : g === 'other'; });
    const ordered = [...all.filter((t) => selTags.includes(t)), ...all.filter((t) => !selTags.includes(t))];
    return { g, all, shown: opened.has(g) ? ordered : ordered.slice(0, Math.max(TOP, selTags.filter((t) => all.includes(t)).length)) };
  }).filter((r) => r.all.length > 0);
  // long-press (touch) or right-click (desktop) on a tag opens the group picker for it
  const hold = useRef<{ t?: ReturnType<typeof setTimeout>; fired?: boolean }>({});
  const holdStart = (id: string) => { hold.current.fired = false; hold.current.t = setTimeout(() => { hold.current.fired = true; setRegroup(id); }, 450); };
  const holdEnd = () => clearTimeout(hold.current.t);
  const active = (selFormat ? 1 : 0) + selTags.length;

  const hasFormats = which !== 'note';
  const diceRef = useRef<Item | null>(null);
  const roll = () => {
    const pick = weightedPick(rows, diceRef.current ?? undefined);
    if (!pick) return;
    diceRef.current = pick;
    onOpen(pick.id);
  };
  const toggleTag = (t: string) => setSelTags((cur) => cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]);

  // Close regroup on Esc key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRegroup(null);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [regroup]);

  // Close regroup on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (regroup && target && !target.closest('.lst-regroup')) setRegroup(null);
    };
    addEventListener('click', onClick);
    return () => removeEventListener('click', onClick);
  }, [regroup]);

  return (
    <div className="lst">
      <div className="lst-top">
        <input className="lst-search" type="search" placeholder="Tìm" aria-label="Tìm trong danh sách" autoComplete="off"
          value={q} onChange={(e) => setQ(e.target.value)} />
        {(hasFormats || allTags.length > 0) && (
          <button type="button" className={'icon lst-filter' + (active ? ' on' : '')} aria-expanded={filterOpen}
            aria-label="Lọc" onClick={() => setFilterOpen((v) => !v)}>
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M3 5h14M6 10h8M8.5 15h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            {active > 0 && !filterOpen && <span className="lst-count">{active}</span>}
          </button>
        )}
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
      {filterOpen && (
        <div className="lst-chips">
          {hasFormats && (
            <div className="lst-chiprow">
              {FORMATS.filter((f) => f !== 'all').map((f) => (
                <button key={f} type="button" className={'chip' + (selFormat === f ? ' on' : '')} aria-pressed={selFormat === f}
                  onClick={() => setSelFormat(selFormat === f ? null : (f as Format))}>{FORMAT_NAME[f]}</button>
              ))}
            </div>
          )}
          {byGroup.map(({ g, all, shown }) => (
            <div key={g} className="lst-group">
              <span className="label lst-glabel">{GROUP_NAME[g]}</span>
              <div className="lst-chiprow">
                {shown.map((t) => (
                  <button key={t} type="button" className={'chip' + (selTags.includes(t) ? ' on' : '') + (regroup === t ? ' hold' : '')}
                    aria-pressed={selTags.includes(t)}
                    onPointerDown={() => holdStart(t)} onPointerUp={holdEnd} onPointerLeave={holdEnd} onPointerCancel={holdEnd}
                    onContextMenu={(e) => { e.preventDefault(); setRegroup(t); }}
                    onClick={() => { if (hold.current.fired) { hold.current.fired = false; return; } toggleTag(t); }}>
                    {store.tags.get(t)?.name ?? t}
                  </button>
                ))}
                {all.length > shown.length && (
                  <button type="button" className="chip more" onClick={() => setOpened((o) => new Set(o).add(g))}>+{all.length - shown.length}</button>
                )}
              </div>
              {regroup && all.includes(regroup) && (
                <div className="lst-regroup">
                  {GROUPS.map((to) => (
                    <button key={to} type="button" className={'chip' + (to === g ? ' on' : '')}
                      onClick={() => { void setTagGroup(regroup, to); setRegroup(null); }}>{GROUP_NAME[to]}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="rows" ref={rowsRef}>
        {rows.map((it) => (
          <Row key={it.id} it={it} rating={ratings.get(it.id) ?? null} current={selectedId === it.id}
            picked={selected ? selected.has(it.id) : undefined} acts={acts} />
        ))}
      </div>
      {(q.trim() || selFormat || selTags.length > 0) && rows.length === 0 && <p className="dia-none">Không thấy.</p>}
    </div>
  );
}