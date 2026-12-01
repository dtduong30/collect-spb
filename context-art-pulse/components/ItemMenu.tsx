'use client';
import { useEffect, useRef, useState } from 'react';
import type { Item, Kind } from '@/lib/types';
import { archive, remove, restore, setKind, setPrivate, setStatus } from '@/lib/actions';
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
  const [toast, setToast] = useState<{ undo: () => Promise<void> } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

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

  const onDelete = async () => {
    close();
    const undo = await remove([item.id]);
    setToast({ undo });
    onDeleted();
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  };

  const undoDelete = async () => {
    if (!toast) return;
    const { undo } = toast;
    setToast(null);
    clearTimeout(toastTimer.current);
    await undo();
  };

  return (
    <>
      <button type="button" className="icon im-trigger" aria-label="⋯" aria-haspopup="menu" onClick={() => setOpen(true)}>⋯</button>
      <dialog ref={dialogRef} className="im-dialog" onCancel={close} onClick={(e) => { if (e.target === dialogRef.current) close(); }}>
        <div className="im-sheet" role="menu">
          {!sub ? (
            <>
              <button type="button" role="menuitem" className={'im-item' + (item.status === 'later' ? ' on' : '')} onClick={() => onStatus('later')}>Sẽ xem</button>
              <button type="button" role="menuitem" className={'im-item' + (item.status === 'watching' ? ' on' : '')} onClick={() => onStatus('watching')}>Đang xem</button>
              <button type="button" role="menuitem" className={'im-item' + (item.status === 'done' ? ' on' : '')} onClick={() => onStatus('done')}>Đã xem</button>
              <button type="button" role="menuitem" className="im-item" onClick={() => setSub(true)}>Đổi loại ›</button>
              <button type="button" role="menuitem" className="im-item" aria-pressed={item.private} onClick={onPrivate}>🔒</button>
              {item.archived
                ? <button type="button" role="menuitem" className="im-item" onClick={onArchive}>Khôi phục</button>
                : <button type="button" role="menuitem" className="im-item" onClick={onArchive}>Lưu trữ</button>}
              <button type="button" role="menuitem" className="im-item danger" onClick={onDelete}>Xoá</button>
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
      {toast && (
        <div className="im-toast" role="status">
          <button type="button" onClick={undoDelete}>Hoàn tác</button>
        </div>
      )}
    </>
  );
}
