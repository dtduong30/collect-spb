'use client';
import { useMemo, useState } from 'react';
import type { Store } from '@/lib/views';
import { folderGroups, matchesText, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { useListFilter } from './ListFilter';
import './List.css';
import './Sites.css'; // same layout as Sites

type Props = { store: Store; selectedId?: string; onOpen(id: string): void };

/** Thư mục tab: every folder link grouped by service (Mega, Google Drive, Yandex Disk, …), rows open the item. */
export default function Folders({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const [q, setQ] = useState('');
  const all = useMemo(() => folderGroups(store, visible), [store, mode]);
  // one base item per folder (groups already split by service, so no repeats); the ≡ filter works on it
  const base = useMemo(() => all.flatMap((g) => g.items), [all]);
  const { button: filterButton, panel: filterPanel, keep: keepFilter, active } = useListFilter(base, store, { formats: false });
  const groups = useMemo(
    () => all.map((g) => ({ ...g, items: g.items.filter((it) => keepFilter(it) && matchesText(it, q, store)) })).filter((g) => g.items.length > 0),
    [all, q, store, keepFilter],
  );
  const hidden = (q.trim() || active > 0) && groups.length === 0;
  return (
    <div className="sit">
      <div className="lst-top">
        <input className="lst-search" type="search" placeholder="Tìm" aria-label="Tìm trong Thư mục" autoComplete="off"
          value={q} onChange={(e) => setQ(e.target.value)} />
        {filterButton}
      </div>
      {filterPanel}
      {groups.map(({ name, items }) => (
        <div key={name} className="sit-group">
          <span className="label sit-tag">{name} · {items.length}</span>
          <div className="rows">
            {items.map((it) => (
              <button
                key={it.id}
                type="button"
                className="row"
                aria-current={selectedId === it.id ? 'true' : undefined}
                onClick={() => onOpen(it.id)}
              >
                <span className="t">{titleOf(it)}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {hidden && <p className="dia-none">Không thấy.</p>}
    </div>
  );
}