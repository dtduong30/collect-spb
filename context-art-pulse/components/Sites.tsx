'use client';
import { useMemo } from 'react';
import type { Store } from '@/lib/views';
import { sitesByTag, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import './Sites.css';

type Props = { store: Store; selectedId?: string; onOpen(id: string): void };

/** Site list: grouped by tag (multi-tag sites repeat), untagged last. Rows show title only. */
export default function Sites({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const groups = useMemo(() => sitesByTag(store, visible), [store, mode]);
  return (
    <div className="sit">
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