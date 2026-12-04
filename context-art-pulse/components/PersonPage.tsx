'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSaveOnLeave } from './useSaveOnLeave';
import type { Store } from '@/lib/views';
import { personItems, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { editPerson } from '@/lib/actions';
import { linkLabel, normLink } from '@/lib/parse';
import type { Item } from '@/lib/types';
import CopyButton from './CopyButton';
import './Detail.css';
import './PersonPage.css';

type Props = { store: Store; id: string; onOpen(itemId: string): void };

/** Person page, laid out like an item's Detail: name + counts, Link (add/remove), Note, then SẼ XEM / ĐÃ XEM rows. */
export default function PersonPage({ store, id, onOpen }: Props) {
  const person = store.people.get(id);
  const mode = useMode();
  const { later, done } = useMemo(() => personItems(store, visible, id), [store, id, mode]);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);
  const lastNoteRef = useRef<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [bad, setBad] = useState(false);

  // sync a pulled note while the field is idle; never touch it mid-typing
  useEffect(() => {
    const el = noteRef.current;
    if (!el || !person || document.activeElement === el) return;
    el.value = person.note;
  }, [person?.note, person?.id]);

  if (!person) return <div className="pp" />;

  // save-on-leave: note value compared against the stored person.note, same comparison
  // the blur handler uses; the last-saved guard prevents double-outbox entries when blur
  // already saved and then unmount/hidden/pagehide fires.
  const saveNote = () => {
    if (!person) return;
    const v = noteRef.current?.value ?? '';
    if (v === lastNoteRef.current) return;
    if (v !== person.note) void editPerson(person.id, { note: v });
    lastNoteRef.current = v;
  };
  useSaveOnLeave(saveNote);

  const addLink = (raw: string) => {
    if (!raw.trim()) { setAdding(false); setBad(false); return; }
    const url = normLink(raw);
    if (!url) { setBad(true); return; }
    if (!person.links.includes(url)) void editPerson(person.id, { links: [...person.links, url] });
    setAdding(false); setBad(false);
  };
  const removeLink = (url: string) => void editPerson(person.id, { links: person.links.filter((l) => l !== url) });

  const group = (name: string, items: Item[]) => items.length > 0 && (
    <div className="pp-group">
      <span className="label pp-group-label">{name} · {items.length}</span>
      <div className="rows">
        {items.map((it) => (
          <button key={it.id} type="button" className="row" onClick={() => onOpen(it.id)}>
            <span className="t">{titleOf(it)}</span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="pp">
      <div className="pp-head">
        <h1 className="pp-title">{person.name}</h1>
        <p className="pp-sub">
          {later.length} sẽ xem · {done.length} đã xem
          {person.aliases.length > 0 && <> · còn gọi là {person.aliases.join(', ')}</>}
        </p>
      </div>
      <div className="dt-section">
        <span className="label">Link</span>
        <div className="pp-links">
          {person.links.map((l) => (
            <span key={l} className="pp-link">
              <a href={l} target="_blank" rel="noopener noreferrer" title={l}>{linkLabel(l)}<span aria-hidden="true"> ↗</span></a>
              <CopyButton text={l} />
              <button type="button" className="dt-pill-x" aria-label={'Xoá link ' + linkLabel(l)} onClick={() => removeLink(l)}>×</button>
            </span>
          ))}
          {adding ? (
            <form className="pp-link-form" onSubmit={(e) => { e.preventDefault(); addLink(new FormData(e.currentTarget).get('u') as string); }}>
              <input name="u" className={'dt-field pp-link-input' + (bad ? ' bad' : '')} type="url" inputMode="url" autoComplete="off" autoFocus
                placeholder="Dán link" aria-label="Link mới" aria-invalid={bad}
                onChange={() => setBad(false)}
                onBlur={(e) => addLink(e.currentTarget.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setAdding(false); setBad(false); } }} />
            </form>
          ) : (
            <button type="button" className="chip dt-add" aria-label="Thêm link" onClick={() => setAdding(true)}>+</button>
          )}
        </div>
      </div>
      <div className="dt-section">
        <span className="label">Note</span>
        <textarea ref={noteRef} className="dt-note pp-note" defaultValue={person.note} aria-label="Note" placeholder="Thêm ghi chú"
          onBlur={saveNote} />
      </div>
      {group('SẼ XEM', later)}
      {group('ĐÃ XEM', done)}
    </div>
  );
}
