'use client';
import { useMemo, useState } from 'react';
import type { Store } from '@/lib/views';
import { matchesText, sitesByTag, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import './List.css';
import './Sites.css';

type Props = { store: Store; selectedId?: string; onOpen(id: string): void };

/** Site list: grouped by tag (multi-tag sites repeat), untagged last. Rows show title only. */
export default function Sites({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const [q, setQ] = useState('');
  const all = useMemo(() => sitesByTag(store, visible), [store, mode]);
  const groups = useMemo(
    () => all.map((g) => ({ ...g, sites: g.sites.filter((it) => matchesText(it, q, store)) })).filter((g) => g.sites.length),
    [all, q, store],
  );
  return (
    <div className="sit">
      <div className="lst-top">
        <input className="lst-search" type="search" placeholder="Tìm" aria-label="Tìm trong Sites" autoComplete="off"
          value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups.map(({ tag, sites }) => (
        <div key={tag?.id || 'untagged'} className="sit-group">
          <span className="label sit-tag">{tag ? tag.name : 'CHƯA CÓ TAG'}</span>
          <div className="rows">
            {sites.map((it) => (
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
    </div>
  );
}