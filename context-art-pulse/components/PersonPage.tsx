'use client';
import { useEffect, useMemo, useRef } from 'react';
import type { Store } from '@/lib/views';
import { personItems, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { editPerson } from '@/lib/actions';
import './PersonPage.css';

type Props = { store: Store; id: string; onOpen(itemId: string): void };

/** Person detail: name, aliases/links/note, their items under SẼ XEM / ĐÃ XEM groups. */
export default function PersonPage({ store, id, onOpen }: Props) {
  const person = store.people.get(id);
  const mode = useMode();
  const { later, done } = useMemo(() => personItems(store, visible, id), [store, id, mode]);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);

  // sync a pulled note while the field is idle; never touch it mid-typing
  useEffect(() => {
    const el = noteRef.current;
    if (!el || !person || document.activeElement === el) return;
    el.value = person.note;
  }, [person?.note, person?.id]);

  if (!person) return <div className="pp" />;

  return (
    <div className="pp">
      <div className="pp-head">
        <h1 className="pp-title">{person.name}</h1>
        {person.aliases.length > 0 && (
          <div className="pp-pills">
            {person.aliases.map((a) => (
              <span key={a} className="pill pp-pill"><span className="label">{a}</span></span>
            ))}
          </div>
        )}
        {person.links.length > 0 && (
          <div className="pp-pills">
            {person.links.map((l) => (
              <a key={l} className="pill pp-pill" href={l} target="_blank" rel="noopener noreferrer"><span className="label">{l}</span></a>
            ))}
          </div>
        )}
      </div>
      <div className="pp-note-wrap">
        <textarea ref={noteRef} className="pp-note" defaultValue={person.note}
          onBlur={(e) => { if (e.target.value !== person.note) void editPerson(person.id, { note: e.target.value }); }} />
      </div>
      {later.length > 0 && (
        <div className="pp-group">
          <span className="label pp-group-label">SẼ XEM</span>
          <div className="rows">
            {later.map((it) => (
              <button key={it.id} type="button" className="row" onClick={() => onOpen(it.id)}>
                <span className="t">{titleOf(it)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {done.length > 0 && (
        <div className="pp-group">
          <span className="label pp-group-label">ĐÃ XEM</span>
          <div className="rows">
            {done.map((it) => (
              <button key={it.id} type="button" className="row" onClick={() => onOpen(it.id)}>
                <span className="t">{titleOf(it)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}