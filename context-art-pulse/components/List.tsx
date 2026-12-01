'use client';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Store, Which } from '@/lib/views';
import { listOf, shownRating, titleOf } from '@/lib/views';
import { visible } from '@/lib/mode';
import { fold } from '@/lib/fold';
import type { Item, Format } from '@/lib/types';
import Stars from './Stars';
import './List.css';

type Props = {
  store: Store;
  which: 'later' | 'watching' | 'note' | { filter: string };
  selectedId?: string;
  onOpen(id: string): void;
  /** multi-select: ⌘/Ctrl/Shift-click on desktop, long-press on touch; once something is selected, taps toggle */
  selected?: Set<string>;
  onToggle?(id: string): void;
};

const FORMATS: (Format | 'all')[] = ['all', 'film', 'series', 'clip', 'folder'];

export default function List({ store, which, selectedId, onOpen, selected, onToggle }: Props) {
  const press = useRef<{ t?: ReturnType<typeof setTimeout>; fired?: boolean }>({});
  const startPress = (id: string) => {
    if (!onToggle) return;
    press.current.fired = false;
    press.current.t = setTimeout(() => { press.current.fired = true; onToggle(id); }, 450);
  };
  const endPress = () => clearTimeout(press.current.t);
  const click = (e: React.MouseEvent, id: string) => {
    if (press.current.fired) { press.current.fired = false; return; } // the long-press already toggled
    if (onToggle && (e.metaKey || e.ctrlKey || e.shiftKey || (selected && selected.size > 0))) onToggle(id);
    else onOpen(id);
  };
  const [q, setQ] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [selFormat, setSelFormat] = useState<Format | null>(null);
  const [selTags, setSelTags] = useState<string[]>([]);
  const inputRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const h = (e: Event) => { setQ((el as any).value); };
    el.addEventListener('input', h);
    return () => el.removeEventListener('input', h);
  }, []);

  const rows = useMemo(() => {
    const base = listOf(store, visible, which as Which);
    return base.filter((it) => {
      if (q.trim()) {
        if (!fold(titleOf(it)).includes(fold(q.trim()))) return false;
      }
      if (selFormat && it.format !== selFormat) return false;
      if (selTags.length && !selTags.every((t) => it.tags.includes(t))) return false;
      return true;
    });
  }, [store, which, q, selFormat, selTags]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const it of listOf(store, visible, which as Which)) for (const t of it.tags) set.add(t);
    return [...set].sort((a, b) => fold(a).localeCompare(fold(b)));
  }, [store, which]);

  const toggleTag = (t: string) => setSelTags((cur) => cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]);

  return (
    <div className="lst">
      <div className="lst-top">
        <sakuga-input
          ref={inputRef}
          class="lst-search"
          placeholder="Tìm"
        />
        <button type="button" className="pill lst-filter" aria-expanded={filterOpen} onClick={() => setFilterOpen((v) => !v)}>
          <span className="label">Lọc</span>
        </button>
      </div>
      {filterOpen && (
        <div className="lst-chips">
          <span className="label">Định dạng</span>
          {FORMATS.map((f) => (
            <button key={f} type="button" className={'pill' + (selFormat === f ? ' on' : '')} onClick={() => setSelFormat(f === 'all' ? null : f)}>
              <span className="label">{f === 'all' ? 'Tất cả' : f.charAt(0).toUpperCase() + f.slice(1)}</span>
            </button>
          ))}
          {allTags.length > 0 && (
            <>
              <span className="label">Tag</span>
              {allTags.map((t) => (
                <button key={t} type="button" className={'pill' + (selTags.includes(t) ? ' on' : '')} onClick={() => toggleTag(t)}>
                  <span className="label">{t}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <div className="rows">
        {rows.map((it) => {
          const dead = it.kind === 'watch' && it.linkState === 'dead';
          const rating = shownRating(it, store.logs);
          return (
            <button
              key={it.id}
              type="button"
              className={'row' + (dead ? ' lst-dead' : '') + (selectedId === it.id ? ' current' : '') + (selected?.has(it.id) ? ' picked' : '')}
              aria-current={selectedId === it.id ? 'true' : undefined}
              aria-pressed={selected ? selected.has(it.id) : undefined}
              onClick={(e) => click(e, it.id)}
              onPointerDown={() => startPress(it.id)} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}
              onContextMenu={(e) => { if (onToggle) e.preventDefault(); }}
            >
              <span className="t">{titleOf(it)}</span>
              <Stars value={rating} />
            </button>
          );
        })}
      </div>
    </div>
  );
}