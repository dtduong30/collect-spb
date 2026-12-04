'use client';
import { useEffect, useRef, useState } from 'react';
import type { Item, Kind } from '@/lib/types';
import { archive, remove, restore, setKind, setPrivate, setStatus, markWatched } from '@/lib/actions';
import { purge } from '@/lib/trash';
import { showUndo } from './UndoToast';
import { MoreIcon } from './Icons';
import './ItemMenu.css';

type Props = { item: Item; onDeleted(): void };

const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'watch', label: 'Xem' },
  { kind: 'site', label: 'Site' },
  { kind: 'note', label: 'Note' },
];

/**
 * ⋯ menu (native <dialog>, fixed bottom sheet on phones). Statuses, kind, private, archive/restore and
 * delete with a 5 s undo toast. All copy is the Vietnamese UI wording from spec §6.4.
 */
export default function ItemMenu({ item, onDeleted }: Props) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState(false);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const close = () => { setOpen(false); setSub(false); };

  const run = async (fn: () => Promise<unknown>) => {
    close();
    await fn();
  };

  const onStatus = (status: 'later' | 'watching' | 'done') => run(() => setStatus([item.id], status));
  const onKind = (kind: Kind) => run(() => setKind([item.id], kind));
  const onPrivate = () => run(() => setPrivate([item.id], !item.private));
  const onArchive = () => run(() => (item.archived ? restore([item.id]) : archive([item.id])));

  // the toast lives in App (UndoToast): onDeleted() navigates back and unmounts this menu
  const onDelete = async () => {
    close();
    const undo = await remove([item.id]);
    showUndo(undo);
    onDeleted();
  };
  // Skips the trash: blanks the item on every device, no undo
  const onPurge = async () => {
    close();
    if (!confirm('Xoá vĩnh viễn mục này? Không khôi phục được.')) return;
    await purge([item.id]);
    onDeleted();
  };

  return (
    <>
      <button type="button" className="icon hb im-trigger" aria-label="Menu" aria-haspopup="menu" onClick={() => setOpen(true)}><MoreIcon size={22} /></button>
      <dialog ref={dialogRef} className="im-dialog" onCancel={close} onClick={(e) => { if (e.target === dialogRef.current) close(); }}>
        <div className="im-sheet" role="menu">
          {!sub ? (
            <>
              {item.kind === 'watch' && (
                <>
                  <button type="button" role="menuitem" className={'im-item' + (item.status === 'later' ? ' on' : '')} onClick={() => onStatus('later')}>Sẽ xem</button>
                  <button type="button" role="menuitem" className={'im-item' + (item.status === 'watching' ? ' on' : '')} onClick={() => onStatus('watching')}>Đang xem</button>
                  <button type="button" role="menuitem" className={'im-item' + (item.status === 'done' ? ' on' : '')} onClick={() => run(() => markWatched(item.id))}>Đã xem</button>
                </>
              )}
              <button type="button" role="menuitem" className="im-item" onClick={() => setSub(true)}>Đổi loại ›</button>
              <button type="button" role="menuitem" className="im-item" aria-pressed={item.private} onClick={onPrivate}>🔒</button>
              {item.archived
                ? <button type="button" role="menuitem" className="im-item" onClick={onArchive}>Khôi phục</button>
                : <button type="button" role="menuitem" className="im-item" onClick={onArchive}>Lưu trữ</button>}
              <button type="button" role="menuitem" className="im-item danger" onClick={onDelete}>Xoá</button>
              <button type="button" role="menuitem" className="im-item danger" onClick={onPurge}>Xoá vĩnh viễn</button>
            </>
          ) : (
            <>
              <button type="button" role="menuitem" className="im-item back" onClick={() => setSub(false)}>‹ Đổi loại</button>
              {KINDS.map((k) => (
                <button key={k.kind} type="button" role="menuitem" className={'im-item' + (item.kind === k.kind ? ' on' : '')} onClick={() => onKind(k.kind)}>{k.label}</button>
              ))}
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
