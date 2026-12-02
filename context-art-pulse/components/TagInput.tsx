'use client';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { fold } from '@/lib/fold';
import { getSnapshot, subscribe, visible } from '@/lib/mode';
import { suggestTags } from '@/lib/tagSuggest';
import type { Store } from '@/lib/views';
import './TagInput.css';

type Props = {
  store: Store;
  /** tag ids already on the item(s): not suggested again */
  exclude?: string[];
  onPick(name: string): void;
  onClose(): void;
};

/**
 * Type a tag; existing tags are suggested accent-insensitively ("hai" → "Hài"), most used first.
 * Enter takes the highlighted suggestion, or creates the typed name. Esc or an empty blur closes.
 */
export default function TagInput({ store, exclude = [], onPick, onClose }: Props) {
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const mode = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const hits = useMemo(() => suggestTags(q, store.items, store.tags, visible, exclude), [q, store, exclude, mode]);

  const pick = (name: string) => { const n = name.trim(); if (n) onPick(n); setQ(''); setHi(0); };
  const typedIsNew = q.trim() && !hits.some((t) => fold(t.name) === fold(q.trim()));

  return (
    <div className="ti">
      <input className="ti-in" autoFocus value={q} autoComplete="off" enterKeyHint="done" aria-label="Tag"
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
          {hits.map((t, i) => (
            <button key={t.id} type="button" className={'chip' + (i === hi && q.trim() ? ' hi' : '')}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(t.name)}>{t.name}</button>
          ))}
          {typedIsNew && (
            <button type="button" className="chip ti-new" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(q)}>+ {q.trim()}</button>
          )}
        </div>
      )}
    </div>
  );
}
