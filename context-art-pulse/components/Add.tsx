'use client';
import { useEffect, useRef, useState } from 'react';
import { addEntry } from '@/lib/actions';
import { useMode } from '@/lib/mode';
import { LockIcon, UnlockIcon } from './Icons';
import { db } from '@/lib/local';
import type { Item } from '@/lib/types';
import { missingSite } from '@/lib/views';
import type { SakugaButton, SakugaInput } from './sakuga.d';
import './Add.css';

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (id: string, existed: boolean, kind: (typeof KINDS)[number]) => void;
  isPrivate: boolean;
  filmHosts: Set<string>;
  /** tab to open on (from the list the + was pressed in); else the last used tab */
  startKind?: (typeof KINDS)[number];
  /** to offer "+ Tạo site" when a pasted link's site is not in Sites yet */
  items: Item[];
};

const KINDS = ['watch', 'site', 'person', 'note'] as const;
type Tabs = HTMLElement & { selected: number };

/**
 * Thêm (spec §6.4). The native <dialog> is the single source of truth: every way out (Huỷ, backdrop, Esc, ⌘Enter)
 * calls dialog.close(), and its `close` event tells the parent. Enter saves and keeps the sheet open for the next entry.
 */
export default function Add({ open, onClose, onSaved, isPrivate, filmHosts, startKind, items }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<SakugaInput>(null);
  const save = useRef<SakugaButton>(null);
  const tabs = useRef<Tabs>(null);
  const kind = useRef(0);
  const [kindIdx, setKindIdx] = useState(0); // kind.current for render (the site chip shows on Xem only)
  const [text, setText] = useState('');
  const { unlocked } = useMode();
  // whether the next save is 🔒: preset from the scope each time the sheet opens, the toggle flips it
  const [priv, setPriv] = useState(isPrivate);
  // the latest props for listeners attached once
  const latest = useRef({ isPrivate: priv, filmHosts, onSaved, onClose });
  latest.current = { isPrivate: unlocked && priv, filmHosts, onSaved, onClose };

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setPriv(isPrivate);
      d.showModal();
      db.meta.get('addKind').then((row) => {
        const i = KINDS.indexOf(startKind ?? (row?.value as (typeof KINDS)[number]));
        kind.current = i < 0 ? 0 : i;
        setKindIdx(kind.current);
        if (tabs.current) tabs.current.selected = kind.current;
      });
      // focus synchronously right after showModal: iOS only raises the keyboard for a focus change
      // inside the same gesture as the element that triggered it; the body renders before this effect
      input.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  // wired per opening: the body (Sakuga tabs/input/button) only exists while open, so the shared animation clock can stop
  useEffect(() => {
    if (!open) return;
    const d = dialog.current!, t = tabs.current!, b = save.current!;
    async function submit(closeAfter: boolean) {
      const el = input.current;
      const text = el?.value.trim();
      if (!el || !text) return;
      const { isPrivate, filmHosts, onSaved } = latest.current;
      const kindSaved: (typeof KINDS)[number] = KINDS[kind.current];
      const r = await addEntry(kindSaved, text, { private: isPrivate, filmHosts });
      // saving a note closes the dialog and opens the note editor for the body; other kinds keep the sheet for another entry
      if (kindSaved === 'note') { d.close(); onSaved(r.id, r.existed, kindSaved); return; }
      if (r.existed || closeAfter) d.close();
      else { b.done(); el.value = ''; setText(''); el.focus(); }
      onSaved(r.id, r.existed, kindSaved);
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing) return; // isComposing: a Vietnamese IME is still choosing a letter
      e.preventDefault();
      void submit(e.metaKey || e.ctrlKey);
    };
    const onTab = (e: Event) => {
      kind.current = (e as CustomEvent<{ index: number }>).detail.index;
      setKindIdx(kind.current);
      void db.meta.put({ key: 'addKind', value: KINDS[kind.current] });
      input.current?.focus();
    };
    const onSave = () => void submit(false);
    const onInput = () => setText(input.current?.value ?? '');
    const el = input.current!;
    const onBackdrop = (e: MouseEvent) => { if (e.target === d) d.close(); }; // a click on ::backdrop targets the dialog itself
    const onClosed = () => latest.current.onClose();
    d.addEventListener('keydown', onKey);
    d.addEventListener('click', onBackdrop);
    d.addEventListener('close', onClosed);
    t.addEventListener('change', onTab);
    b.addEventListener('click', onSave);
    el.addEventListener('input', onInput);
    return () => {
      el.removeEventListener('input', onInput); setText('');
      d.removeEventListener('keydown', onKey); d.removeEventListener('click', onBackdrop); d.removeEventListener('close', onClosed);
      t.removeEventListener('change', onTab); b.removeEventListener('click', onSave);
    };
  }, [open]);

  const newSite = open && KINDS[kindIdx] === 'watch' ? missingSite(items, text) : null;

  return (
    <dialog ref={dialog} className="add-dlg">
      {open && <div className="add-body">
        <sakuga-tabs ref={tabs} label="Loại">
          <option>Xem</option>
          <option>Site</option>
          <option>Diễn viên</option>
          <option>Note</option>
        </sakuga-tabs>
        <sakuga-input ref={input} label="Tên hoặc link" placeholder="Tên hoặc link" />
        {newSite && (
          <button type="button" className="chip add-site" onClick={() => {
            void addEntry('site', newSite.url, { private: unlocked && priv, filmHosts });
            input.current?.focus();
          }}>+ Tạo site {newSite.name}</button>
        )}
        <div className="add-actions">
          {unlocked && (
            <button type="button" className={'icon round add-lock' + (priv ? ' on' : '')} aria-pressed={priv} aria-label="Khoá"
              onClick={() => setPriv((v) => !v)}>{priv ? <LockIcon size={18} /> : <UnlockIcon size={18} />}</button>
          )}
          <button type="button" className="add-cancel" onClick={() => dialog.current?.close()}>Huỷ</button>
          <sakuga-button ref={save} class="add-save">Lưu</sakuga-button>
        </div>
      </div>}
    </dialog>
  );
}
