'use client';
import { useMemo, useState } from 'react';
import type { Store } from '@/lib/views';
import { matchesText, sitesByTag, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import type { Item } from '@/lib/types';
import { useListFilter } from './ListFilter';
import './List.css';
import './Sites.css';

type Props = { store: Store; selectedId?: string; onOpen(id: string): void };

/** Site list: grouped by tag (multi-tag sites repeat), untagged last. Rows show title only. */
export default function Sites({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const [q, setQ] = useState('');
  const all = useMemo(() => sitesByTag(store, visible), [store, mode]);
  // base for the ≡ filter: each live site item once (sitesByTag repeats multi-tag sites)
  const base = useMemo(() => {
    const seen = new Set<string>();
    return all.flatMap((g) => g.sites).filter((it) => { if (seen.has(it.id)) return false; seen.add(it.id); return true; });
  }, [all]);
  const { button: filterButton, panel: filterPanel, keep: keepFilter, active, tags: selTags } = useListFilter(base, store, { formats: false });
  const groups = useMemo(
    // picking tags shows only those tags' groups, so a multi-tag site isn't repeated under its other tags
    () => all.filter((g) => !selTags.length || (g.tag && selTags.includes(g.tag.id)))
      .map((g) => ({ ...g, sites: g.sites.filter((it) => keepFilter(it) && matchesText(it, q, store)) })).filter((g) => g.sites.length),
    [all, q, store, keepFilter, selTags],
  );
  const hidden = (q.trim() || active > 0) && !groups.length;
  return (
    <div className="sit">
      <div className="lst-top">
        <input className="lst-search" type="search" placeholder="Tìm" aria-label="Tìm trong Sites" autoComplete="off"
          value={q} onChange={(e) => setQ(e.target.value)} />
        {filterButton}
      </div>
      {filterPanel}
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
      {hidden && <p className="dia-none">Không thấy.</p>}
    </div>
  );
}