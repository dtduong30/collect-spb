'use client';
import { useState } from 'react';
import { addTag, archiveWithUndo, markWatched, setKind, setPrivate, setStatus } from '@/lib/actions';
import type { Store } from '@/lib/views';
import type { Item, Kind } from '@/lib/types';
import TagInput from './TagInput';
import { showUndo } from './UndoToast';
import './SelectionBar.css';

type Props = { ids: string[]; store: Store; onClear: () => void };

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'watch', label: 'Xem' },
  { kind: 'site', label: 'Site' },
  { kind: 'note', label: 'Note' },
];

/** Bottom bar while items are picked. Every action applies to all of them, then clears the pick. */
export default function SelectionBar({ ids, store, onClear }: Props) {
  const [tagging, setTagging] = useState(false);
  const [kinding, setKinding] = useState(false);
  if (ids.length === 0) return null;
  const items = ids.map((id) => store.items.find((i) => i.id === id)).filter((i): i is Item => !!i);
  const allWatch = items.every((i) => i.kind === 'watch');
  const allPrivate = items.every((i) => i.private);
  const sharedKind = items.length > 0 && items.every((i) => i.kind === items[0].kind) ? items[0].kind : null;
  const run = (fn: () => Promise<unknown>) => () => { void fn().then(onClear); };

  return (
    <div className="sb-bar">
      <div className="sb-head">
        <span className="sb-count">{ids.length}</span>
        <button type="button" className="icon sb-x" aria-label="×" onClick={onClear}>×</button>
      </div>
      {tagging
        ? <TagInput store={store} onPick={(n) => void addTag(ids, n).then(onClear)} onClose={() => setTagging(false)} />
        : kinding
          ? (
            <div className="sb-pills">
              <button type="button" className="chip" onClick={() => setKinding(false)}>‹</button>
              {KINDS.map((k) => (
                <button key={k.kind} type="button" className={'chip' + (sharedKind === k.kind ? ' on' : '')} onClick={run(() => setKind(ids, k.kind))}>{k.label}</button>
              ))}
            </div>
          )
          : (
            <div className="sb-pills">
              {allWatch && (
                <>
                  <button type="button" className="chip" onClick={run(() => setStatus(ids, 'later'))}>Sẽ xem</button>
                  <button type="button" className="chip" onClick={run(() => setStatus(ids, 'watching'))}>Đang xem</button>
                  <button type="button" className="chip" onClick={run(async () => { for (const id of ids) await markWatched(id); })}>Đã xem</button>
                </>
              )}
              <button type="button" className="chip" onClick={() => setTagging(true)}>+ Tag</button>
              <button type="button" className="chip" onClick={() => setKinding(true)}>Đổi loại</button>
              <button type="button" className={'chip' + (allPrivate ? ' on' : '')} aria-pressed={allPrivate} aria-label="Khoá"
                onClick={run(() => setPrivate(ids, !allPrivate))}>🔒</button>
              <button type="button" className="chip" onClick={run(async () => {
                const [n, undo] = await archiveWithUndo(ids);
                showUndo(undo, `Đã lưu trữ ${n}`);
              })}>Lưu trữ</button>
            </div>
          )}
    </div>
  );
}
