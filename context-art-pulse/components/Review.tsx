'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMode, visible } from '@/lib/mode';
import { reviewQueue, suggestPeople, titleOf, type Store } from '@/lib/views';
import { archiveWithUndo, editItem, triage } from '@/lib/actions';
import { isEditableKey, dialogOpen, pinOpen } from '@/lib/keyboard';
import { showUndo } from './UndoToast';
import './Review.css';

export type ReviewProps = {
  store: Store;
  onDone(): void;
  onAddPerson(itemId: string, personId: string): Promise<void>;
};

type Action = 'keep' | 'watched' | 'dead' | 'later';
type Fly = { id: string; dir: 'left' | 'right' };

const SWIPE = 80;   // px past which a swipe commits
const FLY_MS = 190; // let the fly-out play before the card changes

export default function Review({ store, onDone, onAddPerson }: ReviewProps) {
  const mode = useMode(); // re-render on 🔒 changes so `visible` filters private items live
  const queue = useMemo(() => reviewQueue(store, visible), [store, mode]);
  const [cursor, setCursor] = useState(0);
  const card = queue.length ? queue[cursor % queue.length] : undefined;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [flying, setFlying] = useState<Fly | null>(null);

  const startRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef(0);
  const draggingRef = useRef(false);
  const cardElRef = useRef<HTMLDivElement>(null);

  const cardId = card?.id;
  // reset per-card transient state when the card changes
  useEffect(() => {
    setEditing(false);
    setDragging(false);
    setFlying(null);
    dragRef.current = 0;
    draggingRef.current = false;
    startRef.current = null;
    const el = cardElRef.current;
    if (el) el.style.transform = '';
  }, [cardId]);

  // nothing left to triage: leave the screen
  useEffect(() => {
    if (queue.length === 0) onDone();
  }, [queue.length, onDone]);

  const fireAction = (action: Action) => {
    if (!card) return;
    if (action === 'later') setCursor((c) => c + 1); // item stays in queue; show the next
    void triage(card.id, action);
  };

  const archiveDead = async () => {
    const ids = queue.filter((i) => i.linkState === 'dead').map((i) => i.id);
    if (ids.length) {
      const [n, undo] = await archiveWithUndo(ids);
      showUndo(undo, `Đã lưu trữ ${n}`);
    }
  };

  // keys 1-4 (desktop) — ignore when PIN open (dialog), when typing/editable, or when any dialog open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (dialogOpen() || pinOpen()) return; // PIN pad or Thêm/⌘K open
      if (isEditableKey(e)) return;
      const map: Record<string, Action> = { '1': 'keep', '2': 'watched', '3': 'dead', '4': 'later' };
      const action = map[e.key];
      if (action && card) { e.preventDefault(); fireAction(action); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  // swipe (touch / pointer)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (flying) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, a, input, textarea')) return; // let controls handle their own taps
    startRef.current = { x: e.clientX, y: e.clientY };
    dragRef.current = 0;
    draggingRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = startRef.current;
    if (!s || flying) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!draggingRef.current) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) { startRef.current = null; return; } // vertical: let the page scroll
      draggingRef.current = true;
      setDragging(true);
    }
    dragRef.current = dx;
    const el = cardElRef.current;
    if (el) el.style.transform = `translateX(${dx}px)`;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    startRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    const dx = dragRef.current;
    dragRef.current = 0;
    const el = cardElRef.current;
    if (el) el.style.transform = '';
    if (Math.abs(dx) >= SWIPE && card) {
      const dir = dx < 0 ? 'left' : 'right';
      setFlying({ id: card.id, dir });
      const action: Action = dir === 'left' ? 'dead' : 'keep';
      window.setTimeout(() => fireAction(action), FLY_MS);
    }
  };

  const cancelDrag = () => {
    startRef.current = null;
    if (!draggingRef.current) return;
    draggingRef.current = false;
    dragRef.current = 0;
    setDragging(false);
    const el = cardElRef.current;
    if (el) el.style.transform = '';
  };

  const raw = card?.sources?.[0]?.raw ?? '';
  const suggestions = useMemo(
    () => (card ? suggestPeople(raw, [...store.people.values()]).filter((p) => !card.people.includes(p.id) && (!p.private || mode.unlocked)) : []),
    [raw, card, store.people, mode.unlocked],
  );

  const savedRef = useRef(false);
  const saveTitle = async () => {
    if (!card || savedRef.current) return;
    savedRef.current = true;
    const t = draft.trim();
    if (t && t !== titleOf(card)) await editItem(card.id, { title: t });
    setEditing(false);
  };

  const flyClass = flying && card && flying.id === card.id ? ` rv-fly-${flying.dir}` : '';
  const cardClass = `rv-card${dragging ? ' rv-drag' : ''}${flyClass}`;

  return (
    <section className="rv">
      <header className="rv-head">
        <span className="rv-count">{queue.length}</span>
        <button type="button" className="pill rv-arch" onClick={archiveDead}>Lưu trữ</button>
      </header>

      <div className="rv-stage">
        {card && (
          <div
            key={card.id}
            className={cardClass}
            ref={cardElRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancelDrag}
          >
            {editing ? (
              <input
                className="rv-title-edit"
                value={draft}
                autoFocus
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); if (!e.nativeEvent.isComposing) void saveTitle(); }
                  else if (e.key === 'Escape') { e.preventDefault(); setEditing(false); }
                }}
                onBlur={() => void saveTitle()}
              />
            ) : (
              <button
                type="button"
                className="rv-title"
                onClick={() => { setDraft(titleOf(card)); savedRef.current = false; setEditing(true); }}
              >
                {titleOf(card)}
              </button>
            )}

            {raw && <div className="rv-src">{raw}</div>}

            {suggestions.length > 0 && (
              <div className="rv-people">
                {suggestions.map((p) => (
                  <button key={p.id} type="button" className="pill" onClick={() => void onAddPerson(card.id, p.id)}>
                    {p.name}
                  </button>
                ))}
              </div>
            )}

            {card.url && (
              <a className="rv-open pill" href={card.url} target="_blank" rel="noopener noreferrer">Mở link</a>
            )}

            <div className="rv-acts">
              <button type="button" className="rv-act" aria-keyshortcuts="1" aria-label="Giữ (phím 1)" onClick={() => fireAction('keep')}>
                <span className="rv-key" aria-hidden="true">1</span>Giữ
              </button>
              <button type="button" className="rv-act" aria-keyshortcuts="2" aria-label="Đã xem (phím 2)" onClick={() => fireAction('watched')}>
                <span className="rv-key" aria-hidden="true">2</span>Đã xem
              </button>
              <button type="button" className="rv-act" aria-keyshortcuts="3" aria-label="Chết (phím 3)" onClick={() => fireAction('dead')}>
                <span className="rv-key" aria-hidden="true">3</span>Chết
              </button>
              <button type="button" className="rv-act" aria-keyshortcuts="4" aria-label="Để sau (phím 4)" onClick={() => fireAction('later')}>
                <span className="rv-key" aria-hidden="true">4</span>Để sau
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}