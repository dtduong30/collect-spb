'use client';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { fold } from '@/lib/fold';
import { getSnapshot, subscribe } from '@/lib/mode';
import type { Store } from '@/lib/views';
import './PersonInput.css';

type Props = {
  store: Store;
  /** person ids already on the item: not suggested again */
  exclude?: string[];
  onPick(name: string): void;
  onClose(): void;
};

/**
 * Type a person; existing people are suggested accent-insensitively ("binh" → "Bình"), most used first.
 * Enter takes the highlighted suggestion, or creates the typed name. Esc or an empty blur closes.
 */
export default function PersonInput({ store, exclude = [], onPick, onClose }: Props) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const mode = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const hits = useMemo(() => {
    const list = [...store.people.values()].filter((p) => p && !p.deletedAt && !p.mergedInto && !exclude.includes(p.id));
    const pool = mode.unlocked ? list : list.filter((p) => !p.private);
    const f = fold(q.trim());
    const starts = (name: string) => !f || fold(name).startsWith(f) || fold(name).split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(f));
    return pool
      .filter((p) => [p.name, ...p.aliases].some(starts))
      .sort((a, b) => fold(a.name).localeCompare(fold(b.name)))
      .slice(0, 6);
  }, [q, store, exclude, mode]);

  const pick = (name: string) => { const n = name.trim(); if (n) { onPick(n); setQ(''); setHi(0); } };
  const typedIsNew = q.trim() && !hits.some((p) => fold(p.name) === fold(q.trim()));

  return (
    <div className="ti">
      <input className="ti-in" autoFocus value={q} autoComplete="off" enterKeyHint="done" aria-label="Diễn viên"
        onChange={(e) => { setQ(e.target.value); setHi(0); }}
        onBlur={() => { if (!q.trim()) onClose(); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); pick(q.trim() && hits[hi] && fold(hits[hi].name).startsWith(fold(q.trim())) ? hits[hi].name : q); }
        }} />
      {(hits.length > 0 || typedIsNew) && (
        <div className="ti-hits">
          {hits.map((p, i) => (
            <button key={p.id} type="button" className={'chip' + (i === hi && q.trim() ? ' hi' : '')}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p.name)}>{p.name}</button>
          ))}
          {typedIsNew && (
            <button type="button" className="chip ti-new" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(q)}>+ {q.trim()}</button>
          )}
        </div>
      )}
    </div>
  );
}