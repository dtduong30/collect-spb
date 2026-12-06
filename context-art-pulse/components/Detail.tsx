'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '@/lib/views';
import type { Item } from '@/lib/types';
import { titleOf, shownRating, siteAction, siteItems } from '@/lib/views';
import { addTag, editItem, markWatched, setRating, removeTag, setPrivate } from '@/lib/actions';
import { useMode, visible } from '@/lib/mode';
import { LockIcon, UnlockIcon } from './Icons';
import { addPersonByName, removePersonFrom } from '@/lib/itemPeople';
import { editLog, deleteLog } from '@/lib/logs';
import { showUndo } from './UndoToast';
import Stars from './Stars';
import CopyButton from './CopyButton';
import TagInput from './TagInput';
import PersonInput from './PersonInput';
import { GROUPS, groupOf } from '@/lib/tagGroup';
import { related } from '@/lib/related';
import { useSaveOnLeave } from './useSaveOnLeave';

const FORMAT_NAME = { film: 'Phim lẻ', series: 'Phim bộ', clip: 'Clip', playlist: 'Playlist', folder: 'Thư mục' } as const;
const FORMATS = Object.keys(FORMAT_NAME) as (keyof typeof FORMAT_NAME)[];
import './Detail.css';

type Props = {
  store: Store;
  id: string;
  onPerson(personId: string): void;
  onItem?(id: string): void;
};

const googleUrl = (title: string) => 'https://www.google.com/search?q=' + encodeURIComponent(title);

export default function Detail({ store, id, onPerson, onItem }: Props) {
  const item = useMemo(() => store.items.find((i) => i.id === id), [store, id]);
  const mode = useMode();
  const { unlocked } = mode;
  const rel = useMemo(() => (item ? related(store, item, visible) : []), [store, item, mode]);
  const [siteQ, setSiteQ] = useState('');
  const onSite = useMemo(() => (item?.kind === 'site' ? siteItems(store, visible, item, siteQ) : null), [store, item, mode, siteQ]);
  const siteGroup = (name: string, items: Item[]) => onItem && items.length > 0 && (
    <div className="dt-section">
      <span className="label">{name} · {items.length}</span>
      <div className="rows">
        {items.map((it) => (
          <button key={it.id} type="button" className="row" onClick={() => onItem(it.id)}>
            <span className="t">{titleOf(it)}</span>
          </button>
        ))}
      </div>
    </div>
  );
  const relatedSection = onItem && rel.length > 0 ? (
    <div className="dt-section dt-related">
      <span className="label">Liên quan</span>
      <div className="rows">
        {rel.map((r) => (
          <button key={r.item.id} type="button" className="row dt-rel" onClick={() => onItem(r.item.id)}>
            <span className="t">{titleOf(r.item)}</span>
            <span className="why">{r.why}</span>
          </button>
        ))}
      </div>
    </div>
  ) : null;
  const btnRef = useRef<HTMLElement | null>(null);
  const siteBtnRef = useRef<HTMLElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [addingPerson, setAddingPerson] = useState(false);
  const [titleVal, setTitleVal] = useState('');

  // uncontrolled fields: mirror a sync-pulled value only while the field is idle
  const keywordRef = useRef<HTMLInputElement | null>(null);
  const urlRef = useRef<HTMLInputElement | null>(null);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);
  const noteTitleRef = useRef<HTMLInputElement | null>(null);
  const noteBodyRef = useRef<HTMLTextAreaElement | null>(null);
  // track last DOM value saved to prevent double-saving when blur also fires
  const lastTitleRef = useRef<string | null>(null);
  const lastUrlRef = useRef<string | null>(null);
  const lastKeywordRef = useRef<string | null>(null);
  const lastNoteRef = useRef<string | null>(null);
  const lastNoteTitleRef = useRef<string | null>(null);
  const lastNoteBodyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setEditing(false);
    setTitleVal(item.title);
  }, [item?.id]);

  useEffect(() => {
    const el = keywordRef.current;
    if (!el || !item || document.activeElement === el) return;
    el.value = item.keyword ?? '';
  }, [item?.keyword, item?.id]);

  useEffect(() => {
    const el = urlRef.current;
    if (!el || !item || document.activeElement === el) return;
    el.value = item.url ?? '';
  }, [item?.url, item?.id]);

  useEffect(() => {
    const el = noteRef.current;
    if (!el || !item || document.activeElement === el) return;
    el.value = item.note;
  }, [item?.note, item?.id]);

  useEffect(() => {
    const el = noteTitleRef.current;
    if (!el || !item || document.activeElement === el) return;
    el.value = item.title;
  }, [item?.title, item?.id]);

  useEffect(() => {
    const el = noteBodyRef.current;
    if (!el || !item || document.activeElement === el) return;
    el.value = item.note;
  }, [item?.note, item?.id]);

  // empty note page opens ready to type (Thêm Note navigates here right after saving)
  useEffect(() => {
    if (!item || item.note) return;
    noteBodyRef.current?.focus();
  }, [item?.id]);

  useEffect(() => {
    const el = btnRef.current;
    if (!el || !item || item.kind !== 'watch') return;
    const h = () => { void markWatched(item.id).then(() => (el as unknown as { done(): void }).done()); };
    el.addEventListener('click', h);
    return () => el.removeEventListener('click', h);
  }, [item?.id, item?.status]);

  // Save-on-leave helpers: the same comparisons the blur handlers use, guarded by the last
  // saved value so a blur-save followed by unmount/hidden/pagehide does not enqueue two
  // outbox entries for the same unchanged value. Values are read from the field refs.
  const saveTitle = () => {
    if (!item || !editing) return;
    const t = titleVal.trim();
    if (t === lastTitleRef.current) return;
    if (t && t !== item.title) void editItem(item.id, { title: t });
    else if (!t) setTitleVal(item.title);
    lastTitleRef.current = t || item.title;
    setEditing(false);
  };
  const saveUrl = () => {
    if (!item || !urlRef.current) return;
    const v = urlRef.current.value;
    if (v === lastUrlRef.current) return;
    if (v !== (item.url ?? '')) void editItem(item.id, { url: v || null });
    lastUrlRef.current = v;
  };
  const saveKeyword = () => {
    if (!item || !keywordRef.current) return;
    const v = keywordRef.current.value;
    if (v === lastKeywordRef.current) return;
    if (v !== (item.keyword ?? '')) void editItem(item.id, { keyword: v || null });
    lastKeywordRef.current = v;
  };
  const saveNote = () => {
    if (!item || !noteRef.current) return;
    const v = noteRef.current.value;
    if (v === lastNoteRef.current) return;
    if (v !== item.note) void editItem(item.id, { note: v });
    lastNoteRef.current = v;
  };
  const saveNoteTitle = () => {
    if (!item || !noteTitleRef.current) return;
    const v = noteTitleRef.current.value;
    if (v === lastNoteTitleRef.current) return;
    const t = v.trim();
    if (t && t !== item.title) void editItem(item.id, { title: t });
    lastNoteTitleRef.current = v;
  };
  const saveNoteBody = () => {
    if (!item || !noteBodyRef.current) return;
    const v = noteBodyRef.current.value;
    if (v === lastNoteBodyRef.current) return;
    if (v !== item.note) void editItem(item.id, { note: v });
    lastNoteBodyRef.current = v;
  };
  useSaveOnLeave(saveTitle);
  useSaveOnLeave(saveUrl);
  useSaveOnLeave(saveKeyword);
  useSaveOnLeave(saveNote);
  useSaveOnLeave(saveNoteTitle);
  useSaveOnLeave(saveNoteBody);

  if (!item) return null;

  // 🔒 on/off for this item; only an unlocked session sees it (locked, private items are not shown at all)
  const lockToggle = unlocked && (
    <button type="button" className={'icon round dt-lock' + (item.private ? ' on' : '')} aria-pressed={item.private} aria-label="Khoá"
      onClick={() => void setPrivate([item.id], !item.private)}>{item.private ? <LockIcon size={18} /> : <UnlockIcon size={18} />}</button>
  );
  const titleRow = editing ? (
    <div className="dt-head">
      <input
        className="dt-title-input"
        autoFocus
        value={titleVal}
        aria-label="Tên"
        onChange={(e) => setTitleVal(e.target.value)}
        onBlur={saveTitle}
        onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') saveTitle(); if (e.key === 'Escape') { setTitleVal(item.title); setEditing(false); } }}
      />
    </div>
  ) : (
    <div className="dt-head">
      <h1 className="dt-title" title="Bấm để sửa tên">
        <button type="button" className="dt-title-btn"
          onClick={() => { setTitleVal(item.title); setEditing(true); }}>
          {titleOf(item)}
        </button>
      </h1>
      {lockToggle}
    </div>
  );

  const tagGroupOf = (id: string) => { const t = store.tags.get(id); return t ? groupOf(t) : 'other'; };
  const tagRow = (
    <div className="dt-section">
      <span className="label">Tag</span>
      <div className="dt-pills">
        {[...item.tags].sort((a, b) => GROUPS.indexOf(tagGroupOf(a)) - GROUPS.indexOf(tagGroupOf(b))).map((t) => (
          <button key={t} type="button" className="chip dt-tag" title="×" onClick={async () => {
          const undo = await removeTag([item.id], t);
          showUndo(undo, 'Đã bỏ tag');
        }}>
            {store.tags.get(t)?.name ?? t}<span className="dt-x" aria-hidden>×</span>
          </button>
        ))}
        {!tagging && <button type="button" className="chip dt-add" aria-label="Thêm tag" onClick={() => setTagging(true)}>+</button>}
      </div>
      {tagging && <TagInput store={store} exclude={item.tags} onPick={(n) => void addTag([item.id], n)} onClose={() => setTagging(false)} />}
    </div>
  );

  if (item.kind === 'watch') {
    const onRating = (v: number | null) => { void setRating({ itemId: item.id }, v); };
    return (
      <div className="dt dt-watch">
        {titleRow}
        <div className="dt-row dt-format-row">
          <span className="label">Format</span>
          <div className="dt-chips">
            {FORMATS.map((v) => (
              <button key={v} type="button" className={'chip' + (item.format === v ? ' on' : '')}
                onClick={() => void editItem(item.id, { format: item.format === v ? null : v })}>{FORMAT_NAME[v]}</button>
            ))}
          </div>
          <Stars className="dt-stars" value={shownRating(item, store.logs)} onChange={onRating} />
        </div>
        <div className="dt-row dt-field-row">
          <span className="label">Link</span>
          <div className="dt-link-field">
            <input ref={urlRef} className="dt-field" defaultValue={item.url ?? ''}
              onBlur={saveUrl} />
            {item.url && <CopyButton text={item.url} />}
          </div>
        </div>
        <div className="dt-actions">
          <sakuga-button ref={(el) => { btnRef.current = el; }} class="dt-pri">
            {item.status === 'done' ? 'Xem lại' : 'Đã xem'}
          </sakuga-button>
          {item.url && item.linkState !== 'dead'
            ? <a className="pill dt-link" href={item.url} target="_blank" rel="noopener noreferrer">Mở link</a>
            : <a className="pill dt-link" href={googleUrl(titleOf(item))} target="_blank" rel="noopener noreferrer">Tìm Google</a>}
        </div>
        {tagRow}
        <div className="dt-section">
          <span className="label">Diễn viên</span>
          <div className="dt-pills">
            {item.people.map((p) => (
              <span key={p} className="dt-pill-item">
                <button type="button" className="pill dt-pill" onClick={() => onPerson(p)}>
                  <span className="label">{store.people.get(p)?.name ?? p}</span>
                </button>
                <button type="button" className="dt-pill-x" aria-label="×" onClick={async () => {
          const undo = await removePersonFrom(item.id, p);
          showUndo(undo, 'Đã bỏ người');
        }}>×</button>
              </span>
            ))}
            <button type="button" className="chip dt-add" aria-label="Thêm diễn viên" onClick={() => setAddingPerson(true)}>+</button>
          </div>
          {addingPerson && <PersonInput store={store} exclude={item.people}
            onPick={(n) => { void addPersonByName(item.id, n, item.private); setAddingPerson(false); }}
            onClose={() => setAddingPerson(false)} />}
        </div>
        <div className="dt-section">
          <span className="label">Note</span>
          <textarea ref={noteRef} className="dt-note" defaultValue={item.note}
            onBlur={saveNote} />
        </div>
        {store.logs.some((l) => l.itemId === item.id) && (
          <div className="dt-section">
            <span className="label">Nhật ký</span>
            <div className="rows">
              {store.logs
                .filter((l) => l.itemId === item.id)
                .sort((a, b) => b.watchedOn.localeCompare(a.watchedOn) || b.id.localeCompare(a.id))
                .map((l) => (
                  <div key={l.id} className="row dt-log">
                    <input
                      type="date"
                      value={l.watchedOn}
                      className="dt-log-input"
                      aria-label="Ngày xem"
                      onChange={(e) => { void editLog(l.id, { watchedOn: e.target.value }); }}
                    />
                    <Stars value={l.rating ?? null} className="dt-log-stars" onChange={(v) => void editLog(l.id, { rating: v })} />
                    <button type="button" className={`chip ${l.rewatch ? 'on' : ''}`} aria-pressed={l.rewatch} onClick={() => void editLog(l.id, { rewatch: !l.rewatch })}>↻</button>
                    <button type="button" className="dt-log-x" aria-label="×" onClick={async () => {
          const undo = await deleteLog(l.id);
          showUndo(undo, 'Đã xoá lượt xem');
        }}>×</button>
                  </div>
                ))}
            </div>
          </div>
        )}
        {relatedSection}
      </div>
    );
  }

  if (item.kind === 'site') {
    const act = siteAction(item);
    return (
      <div className="dt dt-site">
        {titleRow}
        <div className="dt-row dt-field-row">
          <span className="label">Keyword</span>
          <input ref={keywordRef} className="dt-field" defaultValue={item.keyword ?? ''}
            onBlur={saveKeyword} />
        </div>
        <div className="dt-row dt-field-row">
          <span className="label">Link</span>
          <div className="dt-link-field">
            <input ref={urlRef} className="dt-field" defaultValue={item.url ?? ''}
              onBlur={saveUrl} />
            {item.url && <CopyButton text={item.url} />}
          </div>
        </div>
        <div className="dt-actions">
          <sakuga-button ref={(el) => { siteBtnRef.current = el; }} class="dt-pri" onClick={() => {
            window.open(act.url, '_blank');
            (siteBtnRef.current as unknown as { done(): void })?.done();
          }}>
            {act.type === 'open' ? 'Mở' : 'Tìm'}
          </sakuga-button>
        </div>
        {tagRow}
        <div className="dt-section">
          <span className="label">Note</span>
          <textarea ref={noteRef} className="dt-note" defaultValue={item.note}
            onBlur={saveNote} />
        </div>
        {onItem && (siteQ || (onSite && onSite.later.length + onSite.done.length > 0)) && (
          <div className="dt-section">
            <input className="dt-field" type="search" value={siteQ} onChange={(e) => setSiteQ(e.target.value)}
              placeholder="Lọc link" aria-label="Lọc link trên site này" />
          </div>
        )}
        {siteGroup('SẼ XEM', onSite?.later ?? [])}
        {siteGroup('ĐÃ XEM', onSite?.done ?? [])}
        {relatedSection}
      </div>
    );
  }

  // note: Apple Notes style, a bold title line and a body that fills the page
  return (
    <div className="dt dt-note-page">
      <div className="dt-note-top">
        <input ref={noteTitleRef} className="dt-title-input" defaultValue={item.title} aria-label="Tên"
          onBlur={saveNoteTitle}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); (e.currentTarget.parentElement?.nextElementSibling as HTMLElement | null)?.focus(); } }} />
        {lockToggle}
      </div>
      <textarea ref={noteBodyRef} className="dt-full-note" defaultValue={item.note} aria-label="Note"
        onBlur={saveNoteBody} />
      {relatedSection}
    </div>
  );
}
