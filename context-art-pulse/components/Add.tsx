'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import { addEntry } from '@/lib/actions';
import { db } from '@/lib/local';
import type { SakugaButton, SakugaInput } from './sakuga.d';
import './Add.css';

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (id: string, existed: boolean) => void;
  isPrivate: boolean;
  filmHosts: Set<string>;
};

export default function Add({ open, onClose, onSaved, isPrivate, filmHosts }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<SakugaInput>(null);
  const saveBtnRef = useRef<SakugaButton>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const [kind, setKind] = useState(0); // 0=watch, 1=site, 2=person, 3=note
  const [isOpen, setIsOpen] = useState(false);

  const closeDialog = useCallback(() => {
    setIsOpen(false);
    onClose();
  }, [onClose]);

  // Sync dialog open/close with prop
  useEffect(() => {
    if (open && !isOpen) {
      setIsOpen(true);
      dialogRef.current?.showModal();
      // Restore last kind from meta
      db.meta.get('addKind').then((v: any) => {
        const idx = typeof v === 'string' ? ['watch', 'site', 'person', 'note'].indexOf(v) : 0;
        if (idx >= 0) {
          setKind(idx);
          tabsRef.current?.setAttribute('index', String(idx));
        }
      });
      // Focus input after dialog opens
      setTimeout(() => inputRef.current?.focus(), 0);
    } else if (!open && isOpen) {
      dialogRef.current?.close();
      setIsOpen(false);
    }
  }, [open, isOpen]);

  // Focus input on mount
  useEffect(() => {
    if (isOpen) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (e.metaKey || e.ctrlKey) handleSave(true);
          else handleSave(false);
        } else if (e.key === 'Escape') {
          closeDialog();
        }
      };
      dialogRef.current?.addEventListener('keydown', handleKeyDown);
      return () => dialogRef.current?.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, closeDialog]);

  // Listen for tabs change
  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const handler = (e: CustomEvent) => {
      const idx = e.detail.index;
      setKind(idx);
      db.meta.put({ key: 'addKind', value: ['watch', 'site', 'person', 'note'][idx] });
    };
    el.addEventListener('change', handler as EventListener);
    return () => el.removeEventListener('change', handler as EventListener);
  }, []);

  const handleSave = useCallback(async (closeAfter: boolean) => {
    const el = inputRef.current;
    if (!el) return;
    const text = el.value.trim();
    if (!text) return;
    const kinds = ['watch', 'site', 'person', 'note'] as const;
    const k = kinds[kind];
    const saveBtn = saveBtnRef.current;
    try {
      const result = await addEntry(k, text, { private: isPrivate, filmHosts });
      if (result.existed) {
        closeDialog();
        onSaved(result.id, true);
      } else {
        saveBtn?.done();
        el.value = '';
        el.focus();
        onSaved(result.id, false);
        if (closeAfter) closeDialog();
      }
    } catch {}
  }, [kind, isPrivate, filmHosts, closeDialog, onSaved]);

  const handleCloseClick = (e: React.MouseEvent) => {
    if (e.target === dialogRef.current) closeDialog();
  };

  return (
    <dialog ref={dialogRef} className="add-dlg" onClick={handleCloseClick}>
      <sakuga-tabs
        ref={tabsRef as any}
        label="Loại"
        className="add-tabs"
      >
        <option>Xem</option>
        <option>Site</option>
        <option>Diễn viên</option>
        <option>Note</option>
      </sakuga-tabs>
      <sakuga-input placeholder="Tên hoặc link" ref={inputRef as any} autoFocus />
      <div className="add-actions">
        <button type="button" className="pill" onClick={closeDialog}>Huỷ</button>
        <sakuga-button ref={saveBtnRef as any} class="add-save" onClick={() => handleSave(false)}>Lưu</sakuga-button>
      </div>
    </dialog>
  );
}