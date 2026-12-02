'use client';
import { useState } from 'react';
import { addTag, archive, markWatched, setKind, setPrivate, setStatus } from '@/lib/actions';
import type { Store } from '@/lib/views';
import TagInput from './TagInput';
import './SelectionBar.css';

type Props = { ids: string[]; store: Store; onClear: () => void };

const NEXT_KIND = { watch: 'site', site: 'note', note: 'watch' } as const;

/** Bottom bar while items are picked. Every action applies to all of them, then clears the pick. */
export default function SelectionBar({ ids, store, onClear }: Props) {
  const [tagging, setTagging] = useState(false);
  if (ids.length === 0) return null;
  const items = ids.map((id) => store.items.find((i) => i.id === id)).filter((i) => !!i);
  const allPrivate = items.every((i) => i.private);
  const run = (fn: () => Promise<unknown>) => () => { void fn().then(onClear); };

  return (
    <div className="sb-bar">
      <div className="sb-head">
        <span className="sb-count">{ids.length}</span>
        <button type="button" className="icon sb-x" aria-label="×" onClick={onClear}>×</button>
      </div>
      {tagging
        ? <TagInput store={store} onPick={(n) => void addTag(ids, n).then(onClear)} onClose={() => setTagging(false)} />
        : (
          <div className="sb-pills">
            <button type="button" className="chip" onClick={run(() => setStatus(ids, 'later'))}>Sẽ xem</button>
            <button type="button" className="chip" onClick={run(() => setStatus(ids, 'watching'))}>Đang xem</button>
            <button type="button" className="chip" onClick={run(async () => { for (const id of ids) await markWatched(id); })}>Đã xem</button>
            <button type="button" className="chip" onClick={() => setTagging(true)}>+ Tag</button>
            <button type="button" className="chip" onClick={run(() => setKind(ids, NEXT_KIND[items[0]?.kind ?? 'watch']))}>Đổi loại</button>
            <button type="button" className={'chip' + (allPrivate ? ' on' : '')} aria-pressed={allPrivate} aria-label="🔒"
              onClick={run(() => setPrivate(ids, !allPrivate))}>🔒</button>
            <button type="button" className="chip" onClick={run(() => archive(ids))}>Lưu trữ</button>
          </div>
        )}
    </div>
  );
}
