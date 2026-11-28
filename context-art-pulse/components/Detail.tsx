import { useRef, useState } from 'react';
import { update } from '@/lib/local';
import { applyEdit, type Drafts } from '@/lib/selectors';
import { addTagStored, markPersonStored, setUrl } from '@/lib/triage';
import { fold } from '@/lib/fold';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import { ICON, KIND_NAME } from './ItemList';

const STATUSES = ['Sẽ xem', 'Đang xem', 'Đã xem'] as const;

/** Where the server would post this item (spec §6.8 routing), shown next to the toggle. */
function target(it: Item, ctx: Ctx): string {
  if (it.secret) return 'Không đăng (bí mật)';
  if (it.type === 'source') return it.nsfw ? '🔞sites-nsfw' : '🔍sites';
  if (it.nsfw) {
    const p = it.people.map((id) => ctx.people.get(id)?.name).find(Boolean);
    return p ? `pỏn-corn → bài của ${p}` : 'pỏn-corn (bài mới)';
  }
  if (it.kind !== 'film') return '—';
  const viet = it.tags.some((id) => { const t = ctx.tags.get(id); return t?.grp === 'vùng' && fold(t.name).includes('viet'); });
  return viet ? '⭐phim-việt-đỉnk-kout' : '🍿blockbuster-boulevard';
}

type Props = { item: Item; ctx: Ctx; onClose: () => void; onPerson: (id: string) => void; onSite: (id: string) => void; onDelete: (id: string) => void };

// Keyed by item id in App, so the note/progress drafts reset per item.
export default function Detail({ item: it, ctx, onClose, onPerson, onSite, onDelete }: Props) {
  const [note, setNote] = useState(it.note ?? '');
  const [progress, setProgress] = useState(it.progress ?? '');
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(it.title);
  const [url, setUrlText] = useState(it.url ?? '');
  const [addText, setAddText] = useState({ tag: '', person: '' });
  const dirty = useRef<Drafts>({}); // typed but not saved yet
  // Read the stored row (the prop can be a render behind) and carry unsaved drafts, so a blur save
  // followed at once by a button save can never revert each other.
  const save = async (c: Partial<Item> | ((cur: Item) => Item) = {}) => {
    const drafts = dirty.current;
    try {
      await update('items', it.id, (cur) => (typeof c === 'function' ? c(applyEdit(cur, drafts, {})) : applyEdit(cur, drafts, c)));
      if (dirty.current === drafts) dirty.current = {};
      setErr('');
    } catch { setErr('Không lưu được, thử lại.'); }
  };
  const site = it.siteId ? ctx.sites.get(it.siteId) : undefined;
  const col = it.collectionId ? ctx.collections.get(it.collectionId) : undefined;
  const chip = (label: string, open: (id: string) => void, id: string) => (
    <button key={id} type="button" className="chip" onClick={() => open(id)}>{label}</button>
  );
  // edit mode: ✕ removes the id from the list field
  const rmChip = (field: 'people' | 'tags', id: string, label: string) => (
    <button key={id} type="button" className="chip" aria-label={`Bỏ ${label}`} onClick={() => save((cur) => ({ ...cur, [field]: cur[field].filter((x) => x !== id) }))}>{label} ✕</button>
  );
  const add = (k: 'tag' | 'person') => {
    const name = addText[k].trim();
    if (!name) return;
    setAddText({ ...addText, [k]: '' });
    (k === 'tag' ? addTagStored : markPersonStored)(it.id, name).catch(() => setErr('Không lưu được, thử lại.'));
  };
  const addInput = (k: 'tag' | 'person', ph: string) => (
    <input className="inp" style={{ maxWidth: 200 }} placeholder={ph} aria-label={ph} value={addText[k]} onChange={(e) => setAddText({ ...addText, [k]: e.target.value })}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(k); } }} onBlur={() => add(k)} />
  );
  const threads = [...ctx.collections.values()].filter((c) => !c.deletedAt)
    .map((c) => ({ id: c.id, label: c.channel ? `${c.channel} › ${c.name}` : c.name })).sort((a, b) => fold(a.label).localeCompare(fold(b.label)));
  const name = (m: Map<string, { name: string }>, id: string) => m.get(id)?.name ?? id;

  return (
    <div className="det fade">
      <button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button>
      <div className="dim" style={{ fontSize: 14 }}>
        {ICON[it.kind]} {KIND_NAME[it.kind]} · {it.nsfw ? '18+' : 'SFW'}{it.inbox && ` · ⏳ ${it.inbox}`}{it.archived && ' · Lưu trữ'}
      </div>
      {editing ? (
        <input className="inp" style={{ fontSize: 18, margin: '8px 0' }} aria-label="Tiêu đề" value={title} onChange={(e) => setTitle(e.target.value)}
          onBlur={() => { const t = title.trim(); if (t && t !== it.title) save({ title: t }); else setTitle(it.title); }} />
      ) : (
        <>
          <h2>{it.fetchedTitle || it.title}</h2>
          {it.fetchedTitle && it.fetchedTitle !== it.title && <div className="mu" style={{ fontSize: 14 }}>{it.title}</div>}
        </>
      )}
      <dl>
        {editing
          ? <><dt>Link</dt><dd><input className="inp" aria-label="Link" placeholder="https://…" value={url} onChange={(e) => setUrlText(e.target.value)}
              onBlur={() => { if (url.trim() !== (it.url ?? '')) save((cur) => setUrl(cur, url, ctx.sites)); }} /></dd></>
          : it.url && <><dt>Link</dt><dd style={{ paddingTop: 10 }}><a href={it.url} target="_blank" rel="noreferrer noopener">{it.url}</a></dd></>}
        {it.code && <><dt>Mã</dt><dd style={{ paddingTop: 10 }}>{it.code}</dd></>}
        {editing
          ? <><dt>Diễn viên</dt><dd className="chips">{it.people.map((id) => rmChip('people', id, name(ctx.people, id)))}{addInput('person', '+ Diễn viên…')}</dd></>
          : it.people.length > 0 && <><dt>Diễn viên</dt><dd className="chips">{it.people.map((id) => chip(name(ctx.people, id), onPerson, id))}</dd></>}
        {editing
          ? <><dt>Tag</dt><dd className="chips">{it.tags.map((id) => rmChip('tags', id, name(ctx.tags, id)))}{addInput('tag', '+ Tag…')}</dd></>
          : it.tags.length > 0 && <><dt>Tag</dt><dd className="chips">{it.tags.map((id) => <span key={id} className="chip">{name(ctx.tags, id)}</span>)}</dd></>}
        {it.type === 'watch' && (
          <><dt>Trạng thái</dt><dd className="chips">
            {STATUSES.map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={it.status === s} onClick={() => save({ status: it.status === s ? null : s })}>{s}</button>
            ))}
          </dd></>
        )}
        <dt>Tiến độ</dt>
        <dd><input className="inp" value={progress} placeholder="vd. 42:10, tập 3" onChange={(e) => { setProgress(e.target.value); dirty.current = { ...dirty.current, progress: e.target.value }; }}
          onBlur={() => { if (dirty.current.progress !== undefined) save(); }} /></dd>
        {site && <><dt>Nguồn</dt><dd className="chips">{chip(site.name, onSite, site.id)}</dd></>}
        {editing
          ? <><dt>Thread</dt><dd><select className="inp" aria-label="Thread" value={it.collectionId ?? ''} onChange={(e) => save({ collectionId: e.target.value || null })}>
              <option value="">Không thread</option>
              {threads.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select></dd></>
          : col && <><dt>Thread</dt><dd style={{ paddingTop: 10 }}>{col.channel ? `${col.channel} › ` : ''}{col.name}</dd></>}
        <dt>Discord</dt>
        <dd>
          <label className="check">
            <input type="checkbox" checked={it.postToDiscord && !it.secret} disabled={it.secret} onChange={(e) => save({ postToDiscord: e.target.checked })} />
            <span className="mu" style={{ fontSize: 15 }}>{target(it, ctx)}</span>
          </label>
        </dd>
      </dl>
      <label className="dim" style={{ fontSize: 14, display: 'block', margin: '4px 0 6px' }} htmlFor="note">Ghi chú</label>
      <textarea id="note" className="note" value={note} placeholder="Ghi gì cũng được: cảnh hay ở phút 12, xem cùng ai, cảm nhận…"
        onChange={(e) => { setNote(e.target.value); dirty.current = { ...dirty.current, note: e.target.value }; }}
        onBlur={() => { if (dirty.current.note !== undefined) save(); }} />
      {err && <p className="err" role="alert">{err}</p>}
      {it.sources.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary className="dim" style={{ fontSize: 14 }}>Nguồn gốc ({it.sources.length})</summary>
          {it.sources.map((s, i) => <pre key={i}>{s.origin} › {s.group}{'\n'}{s.raw}</pre>)}
        </details>
      )}
      <div className="acts" style={{ marginTop: 12 }}>
        <button type="button" className="btn" aria-pressed={editing} onClick={() => { setEditing(!editing); setTitle(it.title); setUrlText(it.url ?? ''); }}>{editing ? 'Xong' : 'Sửa'}</button>
        {it.archived
          ? <button type="button" className="btn" onClick={() => save({ archived: false })}>Khôi phục</button>
          : <button type="button" className="btn warn" onClick={() => save({ archived: true })}>Lưu trữ</button>}
        <button type="button" className="btn warn" onClick={() => onDelete(it.id)}>Xoá</button>
      </div>
    </div>
  );
}
