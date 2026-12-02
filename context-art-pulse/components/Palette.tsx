'use client';
import { useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import type { Command } from '@/lib/commands';
import { available } from '@/lib/commands';
import type { Store } from '@/lib/views';
import { lazySearch } from '@/lib/search';
import { visible } from '@/lib/mode';
import type { Item } from '@/lib/types';
import './Palette.css';

export type PaletteItem = {
  type: 'item' | 'person' | 'command';
  id: string;
  label: string;
  title?: string;
  kind?: string;
  archived?: boolean;
};

type Props = {
  open: boolean;
  onClose: () => void;
  store: Store;
  selection: string[];
  openItem: (id: string) => void;
  openPerson: (id: string) => void;
  commands: Command[];
};

export default function Palette({ open, onClose, store, selection, openItem, openPerson, commands }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PaletteItem[]>([]);
  const [highlighted, setHighlighted] = useState(0);

  const closeDialog = useCallback(() => {
    dialogRef.current?.close();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (open) {
      dialogRef.current?.showModal();
      inputRef.current?.focus();
    } else {
      dialogRef.current?.close();
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDialog(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open, closeDialog]);

  const lazy = useRef(lazySearch());

  useEffect(() => {
    const q = query.trim();
    const avail = available(commands, selection);
    if (!q) {
      setResults(avail.map((c) => ({ type: 'command' as const, id: c.id, label: c.label })));
      setHighlighted(0);
      return;
    }
    const ctx = { people: store.people, tags: store.tags };
    const vis = (it: Item) => visible(it) && !it.deletedAt;
    const out = lazy.current(store.items, ctx, q, vis);
    const res: PaletteItem[] = [];
    if (out) {
      for (const it of out.watch) res.push({ type: 'item', id: it.id, label: it.title, title: it.title, kind: it.kind === 'watch' ? 'XEM' : 'SITE', archived: !!it.archived });
      for (const it of out.source) res.push({ type: 'item', id: it.id, label: it.title, title: it.title, kind: it.kind === 'watch' ? 'XEM' : it.kind === 'site' ? 'SITE' : 'NOTE', archived: !!it.archived });
      for (const p of out.people) res.push({ type: 'person', id: p.id, label: p.name });
    }
    for (const c of avail) {
      const lab = c.label.toLowerCase();
      if (lab.includes(q.toLowerCase()) || c.terms.some((t) => t.toLowerCase().includes(q.toLowerCase()))) {
        res.push({ type: 'command', id: c.id, label: c.label });
      }
    }
    setResults(res.slice(0, 12));
    setHighlighted(0);
  }, [query, store, selection, commands]);

  const runAt = useCallback((i: number) => {
    const res = results[i];
    if (!res) return;
    if (res.type === 'item') { openItem(res.id); closeDialog(); }
    else if (res.type === 'person') { openPerson(res.id); closeDialog(); }
    else {
      const cmd = commands.find((c) => c.id === res.id);
      if (!cmd) return;
      if (cmd.needs === 'selection' && selection.length === 0) return;
      closeDialog();
      cmd.run(selection);
    }
  }, [results, commands, selection, openItem, openPerson, closeDialog]);

  const runSelected = useCallback(() => {
    runAt(highlighted);
  }, [highlighted, runAt]);

  const moveHighlight = useCallback((delta: number) => {
    setHighlighted((h) => {
      const next = h + delta;
      if (next < 0) return results.length - 1;
      if (next >= results.length) return 0;
      return next;
    });
  }, [results.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); runSelected(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveHighlight(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveHighlight(-1); }
  };

  const onInput = (e: React.FormEvent<HTMLInputElement>) => setQuery(e.currentTarget.value);

  return (
    <dialog ref={dialogRef} className="palette-dlg" onClick={(e) => { if (e.target === dialogRef.current) closeDialog(); }}>
      <input
        ref={inputRef}
        className="palette-input"
        placeholder="Tìm"
        autoComplete="off"
        autoFocus
        value={query}
        onInput={onInput}
        onKeyDown={onKeyDown}
      />
      <div className="palette-results">
        {results.length === 0 && !query.trim() && <div className="palette-empty">Lệnh</div>}
        {results.map((r, i) => {
          const active = i === highlighted;
          return (
            <button key={r.id} type="button" className={`palette-row${active ? ' active' : ''}${r.archived ? ' archived' : ''}`}
              onClick={() => runAt(i)}>
              <span className="palette-title">{r.title || r.label}</span>
              {r.kind && <span className="label">{r.kind}</span>}
            </button>
          );
        })}
      </div>
    </dialog>
  );
}