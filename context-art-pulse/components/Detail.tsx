'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '@/lib/views';
import { titleOf, shownRating, siteAction } from '@/lib/views';
import { addTag, editItem, markWatched, setRating, removeTag } from '@/lib/actions';
import Stars from './Stars';
import ItemMenu from './ItemMenu';
import TagInput from './TagInput';
import { GROUPS, groupOf } from '@/lib/tagGroup';

const FORMAT_NAME = { film: 'Phim lẻ', series: 'Phim bộ', clip: 'Clip', folder: 'Thư mục' } as const;
import './Detail.css';

type Props = { store: Store; id: string; onPerson(personId: string): void; onDeleted(): void };

const googleUrl = (title: string) => 'https://www.google.com/search?q=' + encodeURIComponent(title);

export default function Detail({ store, id, onPerson, onDeleted }: Props) {
  const item = useMemo(() => store.items.find((i) => i.id === id), [store, id]);
  const btnRef = useRef<HTMLElement | null>(null);
  const siteBtnRef = useRef<HTMLElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [titleVal, setTitleVal] = useState('');

  useEffect(() => {
    if (!item) return;
    setEditing(false);
    setTitleVal(item.title);
  }, [item?.id]);

  useEffect(() => {
    const el = btnRef.current;
    if (!el || !item || item.kind !== 'watch') return;
    const h = () => { void markWatched(item.id).then(() => (el as unknown as { done(): void }).done()); };
    el.addEventListener('click', h);
    return () => el.removeEventListener('click', h);
  }, [item?.id, item?.status]);

  if (!item) return null;

  const saveTitle = async () => {
    const t = titleVal.trim();
    if (t && t !== item.title) await editItem(item.id, { title: t });
    setEditing(false);
  };

  const titleRow = editing ? (
    <div className="dt-head">
      <input
        className="dt-title-input"
        autoFocus
        defaultValue={item.title}
        onBlur={saveTitle}
        onKeyDown={(e) => { if (e.key === 'Enter') saveTitle(); if (e.key === 'Escape') setEditing(false); }}
      />
    </div>
  ) : (
    <div className="dt-head">
      <h1 className="dt-title" onClick={() => setEditing(true)}>{titleOf(item)}</h1>
    </div>
  );

  const tagGroupOf = (id: string) => { const t = store.tags.get(id); return t ? groupOf(t) : 'other'; };
  const tagRow = (
    <div className="dt-section">
      <span className="label">Tag</span>
      <div className="dt-pills">
        {[...item.tags].sort((a, b) => GROUPS.indexOf(tagGroupOf(a)) - GROUPS.indexOf(tagGroupOf(b))).map((t) => (
          <button key={t} type="button" className="chip dt-tag" title="×" onClick={() => removeTag([item.id], t)}>
            {store.tags.get(t)?.name ?? t}<span className="dt-x" aria-hidden>×</span>
          </button>
        ))}
        {!tagging && <button type="button" className="chip dt-add" aria-label="+ Tag" onClick={() => setTagging(true)}>+</button>}
      </div>
      {tagging && <TagInput store={store} exclude={item.tags} onPick={(n) => void addTag([item.id], n)} onClose={() => setTagging(false)} />}
    </div>
  );

  if (item.kind === 'watch') {
    const onRating = (v: number | null) => { void setRating({ itemId: item.id }, v); };
    return (
      <div className="dt dt-watch">
        {titleRow}
        <div className="dt-row">
          <span className="label dt-format">{item.format ? FORMAT_NAME[item.format] : ''}</span>
          <Stars className="dt-stars" value={shownRating(item, store.logs)} onChange={onRating} />
        </div>
        <div className="dt-actions">
          <sakuga-button ref={(el) => { btnRef.current = el; }} class="dt-pri">
            {item.status === 'done' ? 'Xem lại' : 'Đã xem'}
          </sakuga-button>
          {item.url && item.linkState !== 'dead'
            ? <a className="pill dt-link" href={item.url} target="_blank" rel="noopener noreferrer">Mở link</a>
            : <a className="pill dt-link" href={googleUrl(titleOf(item))} target="_blank" rel="noopener noreferrer">Tìm Google</a>}
          <ItemMenu item={item} onDeleted={onDeleted} />
        </div>
        {tagRow}
        {item.people.length > 0 && (
          <div className="dt-section">
            <span className="label">Diễn viên</span>
            <div className="dt-pills">
              {item.people.map((p) => (
                <button key={p} type="button" className="pill dt-pill" onClick={() => onPerson(p)}>
                  <span className="label">{store.people.get(p)?.name ?? p}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="dt-section">
          <span className="label">Note</span>
          <textarea className="dt-note" defaultValue={item.note} onBlur={(e) => void editItem(item.id, { note: e.target.value })} />
        </div>
        {store.logs.some((l) => l.itemId === item.id) && (
          <div className="dt-section">
            <span className="label">Nhật ký</span>
            <div className="rows">
              {store.logs.filter((l) => l.itemId === item.id).map((l) => (
                <div key={l.id} className="row dt-log">
                  <span className="t dt-log-date">{l.watchedOn.slice(8, 10)}/{l.watchedOn.slice(5, 7)}/{l.watchedOn.slice(0, 4)}</span>
                  <Stars value={l.rating ?? null} className="dt-log-stars" />
                  {l.rewatch && <span className="dt-log-re">↻</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (item.kind === 'site') {
    const act = siteAction(item);
    return (
      <div className="dt dt-site">
        {titleRow}
        <div className="dt-row">
          <span className="label">Keyword</span>
          <input className="dt-field" defaultValue={item.keyword ?? ''} onBlur={(e) => void editItem(item.id, { keyword: e.target.value || null })} />
        </div>
        <div className="dt-row">
          <span className="label">Link</span>
          <input className="dt-field" defaultValue={item.url ?? ''} onBlur={(e) => void editItem(item.id, { url: e.target.value || null })} />
        </div>
        <div className="dt-actions">
          <sakuga-button ref={(el) => { siteBtnRef.current = el; }} class="dt-pri" onClick={() => {
            window.open(act.url, '_blank');
            (siteBtnRef.current as unknown as { done(): void })?.done();
          }}>
            {act.type === 'open' ? 'Mở' : 'Tìm'}
          </sakuga-button>
          <ItemMenu item={item} onDeleted={onDeleted} />
        </div>
        {tagRow}
        <div className="dt-section">
          <span className="label">Note</span>
          <textarea className="dt-note" defaultValue={item.note} onBlur={(e) => void editItem(item.id, { note: e.target.value })} />
        </div>
      </div>
    );
  }

  // note: Apple Notes style, a bold title line and a body that fills the page
  return (
    <div className="dt dt-note-page">
      <div className="dt-note-top">
        <input className="dt-title-input" defaultValue={item.title} aria-label="Tên"
          onBlur={(e) => { const t = e.target.value.trim(); if (t && t !== item.title) void editItem(item.id, { title: t }); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); (e.currentTarget.parentElement?.nextElementSibling as HTMLElement | null)?.focus(); } }} />
        <ItemMenu item={item} onDeleted={onDeleted} />
      </div>
      <textarea className="dt-full-note" defaultValue={item.note} aria-label="Note"
        onBlur={(e) => { if (e.target.value !== item.note) void editItem(item.id, { note: e.target.value }); }} />
    </div>
  );
}