import { useRef, useState } from 'react';
import { db, write } from '@/lib/local';
import { applyEdit, type Drafts } from '@/lib/selectors';
import { fold } from '@/lib/fold';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import { ICON, KIND_NAME } from './ItemList';
import type { Tab } from './TabBar';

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

type Props = { item: Item; ctx: Ctx; onClose: () => void; onGo: (t: Tab) => void };

// Keyed by item id in App, so the note/progress drafts reset per item.
export default function Detail({ item: it, ctx, onClose, onGo }: Props) {
  const [note, setNote] = useState(it.note ?? '');
  const [progress, setProgress] = useState(it.progress ?? '');
  const [err, setErr] = useState('');
  const dirty = useRef<Drafts>({}); // typed but not saved yet
  // Read the stored row (the prop can be a render behind) and carry unsaved drafts, so a blur save
  // followed at once by a button save can never revert each other.
  const save = async (c: Partial<Item> = {}) => {
    const drafts = dirty.current;
    try {
      const cur = await db.items.get(it.id);
      if (!cur) return;
      await write('items', applyEdit(cur, drafts, c));
      if (dirty.current === drafts) dirty.current = {};
      setErr('');
    } catch { setErr('Không lưu được, thử lại.'); }
  };
  const site = it.siteId ? ctx.sites.get(it.siteId) : undefined;
  const col = it.collectionId ? ctx.collections.get(it.collectionId) : undefined;
  const chip = (label: string, tab: Tab, key: string) => (
    // ponytail: goes to the space only; Tasks 11/12 open the person/site page
    <button key={key} type="button" className="chip" onClick={() => onGo(tab)}>{label}</button>
  );

  return (
    <div className="det fade">
      <button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button>
      <div className="dim" style={{ fontSize: 14 }}>
        {ICON[it.kind]} {KIND_NAME[it.kind]} · {it.nsfw ? '18+' : 'SFW'}{it.inbox && ` · ⏳ ${it.inbox}`}{it.archived && ' · Lưu trữ'}
      </div>
      <h2>{it.fetchedTitle || it.title}</h2>
      {it.fetchedTitle && it.fetchedTitle !== it.title && <div className="mu" style={{ fontSize: 14 }}>{it.title}</div>}
      <dl>
        {it.url && <><dt>Link</dt><dd style={{ paddingTop: 10 }}><a href={it.url} target="_blank" rel="noreferrer noopener">{it.url}</a></dd></>}
        {it.code && <><dt>Mã</dt><dd style={{ paddingTop: 10 }}>{it.code}</dd></>}
        {it.people.length > 0 && <><dt>Người</dt><dd className="chips">{it.people.map((id) => chip(ctx.people.get(id)?.name ?? id, 'nguoi', id))}</dd></>}
        {it.tags.length > 0 && <><dt>Tag</dt><dd className="chips">{it.tags.map((id) => <span key={id} className="chip">{ctx.tags.get(id)?.name ?? id}</span>)}</dd></>}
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
        {site && <><dt>Nguồn</dt><dd className="chips">{chip(site.name, 'nguon', site.id)}</dd></>}
        {col && <><dt>Bộ sưu tập</dt><dd style={{ paddingTop: 10 }}>{col.name}</dd></>}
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
      <div style={{ marginTop: 12 }}>
        {it.archived
          ? <button type="button" className="btn" onClick={() => save({ archived: false })}>Khôi phục</button>
          : <button type="button" className="btn warn" onClick={() => save({ archived: true })}>Lưu trữ</button>}
      </div>
    </div>
  );
}
