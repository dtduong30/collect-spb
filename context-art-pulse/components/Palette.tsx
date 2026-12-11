'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import type { Command } from '@/lib/commands';
import { available, matchCommands } from '@/lib/commands';
import type { Store } from '@/lib/views';
import { titleOf } from '@/lib/views';
import { lazySearch } from '@/lib/search';
import { recentIds } from '@/lib/recent';
import { visible } from '@/lib/mode';
import type { Item } from '@/lib/types';
import './Palette.css';

export type PaletteItem = {
  type: 'item' | 'person' | 'command';
  id: string;
  label: string;
  kind?: string;
  archived?: boolean;
};

type Mode = 'search' | 'commands';
type Props = {
  open: boolean;
  mode: Mode;
  onMode: (m: Mode) => void;
  onClose: () => void;
  store: Store;
  selection: string[];
  openItem: (id: string) => void;
  openPerson: (id: string) => void;
  commands: Command[];
};

const KIND: Record<Item['kind'], string> = { watch: 'XEM', site: 'SITE', note: 'NOTE' };
const STATUS: Record<string, string> = { later: 'SẼ XEM', watching: 'ĐANG XEM', done: 'ĐÃ XEM' };
const itemRow = (it: Item): PaletteItem => ({ type: 'item', id: it.id, label: titleOf(it), kind: (it.status && STATUS[it.status]) || KIND[it.kind], archived: !!it.archived });
const phone = () => matchMedia('(max-width: 899.98px)').matches;

/**
 * Two modes (GitHub style): Tìm finds items and people (empty box = recently opened), Lệnh runs commands.
 * `>` first in Tìm switches to Lệnh; Backspace on an empty Lệnh box goes back. On phones Lệnh is a bottom sheet
 * that does not focus the box, so no keyboard pops up.
 */
export default function Palette({ open, mode, onMode, onClose, store, selection, openItem, openPerson, commands }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PaletteItem[]>([]);
  const [highlighted, setHighlighted] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);

  const lazy = useRef(lazySearch());

  const closeDialog = useCallback(() => {
    dialogRef.current?.close();
    setQuery('');
    onClose();
  }, [onClose]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!open) { d?.close(); return; }
    setRecent(recentIds());
    // build the search index while the user is still looking, not on the first keystroke
    const warm = () => lazy.current.warm(store.items, { people: store.people, tags: store.tags });
    const idle = globalThis.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 50));
    idle(warm);
    if (!d?.open) d?.showModal();
    if (mode === 'commands' && phone()) inputRef.current?.blur();
    else inputRef.current?.focus();
  }, [open, mode]);


  useEffect(() => {
    const q = query.trim();
    let res: PaletteItem[];
    if (mode === 'commands') {
      res = matchCommands(available(commands, selection), q).map((c) => ({ type: 'command', id: c.id, label: c.label }));
    } else if (!q) {
      const byId = new Map(store.items.map((it) => [it.id, it]));
      res = recent.map((id) => byId.get(id)).filter((it): it is Item => !!it && visible(it) && !it.deletedAt).map(itemRow);
    } else {
      const out = lazy.current(store.items, { people: store.people, tags: store.tags }, q, (it: Item) => visible(it) && !it.deletedAt);
      res = out ? [...out.watch.map(itemRow), ...out.source.map(itemRow), ...out.people.map((p) => ({ type: 'person' as const, id: p.id, label: p.name }))] : [];
      res = res.slice(0, 12);
    }
    setResults(res);
    setHighlighted(0);
  }, [query, mode, recent, store, selection, commands]);

  const runAt = (i: number) => {
    const res = results[i];
    if (!res) return;
    if (res.type === 'item') { openItem(res.id); closeDialog(); return; }
    if (res.type === 'person') { openPerson(res.id); closeDialog(); return; }
    const cmd = commands.find((c) => c.id === res.id);
    if (!cmd || (cmd.needs === 'selection' && selection.length === 0)) return;
    closeDialog();
    cmd.run(selection);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const n = results.length;
    if (e.key === 'Enter') { e.preventDefault(); runAt(highlighted); }
    else if (e.key === 'ArrowDown' && n) { e.preventDefault(); setHighlighted((h) => (h + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setHighlighted((h) => (h - 1 + n) % n); }
    else if (e.key === 'Backspace' && mode === 'commands' && !e.currentTarget.value) { e.preventDefault(); onMode('search'); }
  };

  const onInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.currentTarget.value;
    if (mode === 'search' && v.startsWith('>')) { setQuery(v.slice(1).trimStart()); onMode('commands'); }
    else setQuery(v);
  };

  return (
    <dialog ref={dialogRef} className={'palette-dlg' + (mode === 'commands' ? ' cmds' : '')}
      onCancel={(e) => { e.preventDefault(); closeDialog(); }}
      onClick={(e) => { if (e.target === dialogRef.current) closeDialog(); }}>
      <div className="palette-bar">
        <input
          ref={inputRef}
          className="palette-input"
          placeholder={mode === 'commands' ? 'Lệnh' : 'Tìm'}
          aria-label={mode === 'commands' ? 'Lệnh' : 'Tìm'}
          autoComplete="off"
          value={query}
          onChange={onInput}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="palette-close" onClick={closeDialog}>Huỷ</button>
      </div>
      <div className="palette-results">
        {mode === 'search' && !query.trim() && results.length === 0 && null}
        {results.map((r, i) => (
          <button key={r.type + r.id} type="button" className={'palette-row' + (i === highlighted ? ' active' : '') + (r.archived ? ' archived' : '')}
            onClick={() => runAt(i)}>
            <span className="palette-title">{r.label}</span>
            {r.kind && <span className="label">{r.kind}</span>}
          </button>
        ))}
      </div>
    </dialog>
  );
}
