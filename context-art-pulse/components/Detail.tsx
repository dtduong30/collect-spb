import { useRef, useState, type KeyboardEvent } from 'react';
import { update } from '@/lib/local';
import { applyEdit, nextStatus, type Drafts } from '@/lib/selectors';
import { addTagStored, markPersonStored, setUrl } from '@/lib/triage';
import { fold } from '@/lib/fold';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import Menu, { MenuItem } from './Menu';

/** Where the server would post this item (spec §6.8 routing), shown next to the Discord toggle. */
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

/** IME-safe Enter: an Enter that confirms an IME candidate (isComposing, or Safari's keyCode 229) is not a commit. */
const onEnter = (fn: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
  e.currentTarget.blur(); // blur runs the save, so Enter and tapping away share one path
  fn();
};

type Props = { item: Item; ctx: Ctx; onClose: () => void; onPerson: (id: string) => void; onSite: (id: string) => void; onDelete: (id: string) => void };
type Kind = 'person' | 'tag';

// Keyed by item id in App, so every draft resets per item. Notes-style: every field edits in place, saves on blur.
export default function Detail({ item: it, ctx, onClose, onPerson, onSite, onDelete }: Props) {
  const [title, setTitle] = useState(it.title || it.fetchedTitle || '');
  const [url, setUrlText] = useState(it.url ?? '');
  const [note, setNote] = useState(it.note ?? '');
  const [progress, setProgress] = useState(it.progress ?? '');
  const [adding, setAdding] = useState<Kind | null>(null);
  const [err, setErr] = useState('');
  const dirty = useRef<Drafts>({}); // typed but not saved yet
  // Read the stored row (the prop can be a render behind) and carry unsaved drafts, so a blur save
  // followed at once by another save can never revert each other.
  const save = async (c: Partial<Item> | ((cur: Item) => Item) = {}) => {
    const drafts = dirty.current;
    try {
      await update('items', it.id, (cur) => (typeof c === 'function' ? c(applyEdit(cur, drafts, {})) : applyEdit(cur, drafts, c)));
      if (dirty.current === drafts) dirty.current = {};
      setErr('');
    } catch { setErr('Không lưu được, thử lại.'); }
  };
  const saveTitle = () => {
    const t = title.trim();
    if (t && t !== it.title) save({ title: t });
    else setTitle(it.title || it.fetchedTitle || ''); // empty or unchanged: nothing to write
  };
  const add = (k: Kind, raw: string) => {
    setAdding(null);
    const n = raw.trim();
    if (n) (k === 'tag' ? addTagStored : markPersonStored)(it.id, n).catch(() => setErr('Không lưu được, thử lại.'));
  };
  const remove = (field: 'people' | 'tags', id: string) => save((cur) => ({ ...cur, [field]: cur[field].filter((x) => x !== id) }));

  const site = it.siteId ? ctx.sites.get(it.siteId) : undefined;
  const threads = [...ctx.collections.values()].filter((c) => !c.deletedAt)
    .map((c) => ({ id: c.id, label: c.channel ? `${c.channel} › ${c.name}` : c.name }))
    .sort((a, b) => fold(a.label).localeCompare(fold(b.label)));

  /** One chip row: chips, then `+` that turns into an inline input (Enter/blur adds, Escape cancels). */
  const row = (k: Kind, field: 'people' | 'tags', ids: string[], names: Map<string, { name: string }>, open?: (id: string) => void) => (
    <div className="chips">
      {ids.map((id) => {
        const n = names.get(id)?.name ?? id;
        return (
          <span key={id} className={k === 'person' ? 'chip fill det-chip' : 'chip det-chip'}>
            {open ? <button type="button" onClick={() => open(id)}>{n}</button> : <span>{n}</span>}
            <button type="button" aria-label={`Bỏ ${n}`} onClick={() => remove(field, id)}>×</button>
          </span>
        );
      })}
      {adding === k ? (
        <input className="inp" style={{ width: 180 }} autoFocus aria-label={k === 'person' ? 'Thêm diễn viên' : 'Thêm tag'}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.currentTarget.value = ''; setAdding(null); } else onEnter(() => {})(e); }}
          onBlur={(e) => add(k, e.currentTarget.value)} />
      ) : (
        <button type="button" className="chip" aria-label={k === 'person' ? 'Thêm diễn viên' : 'Thêm tag'} onClick={() => setAdding(k)}>+</button>
      )}
    </div>
  );

  return (
    <div className="det fade">
      <div className="det-top">
        <button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button>
        <Menu label="Thêm thao tác">
          <input className="inp" aria-label="Tiến độ" placeholder="Tiến độ" value={progress}
            onChange={(e) => { setProgress(e.target.value); dirty.current = { ...dirty.current, progress: e.target.value }; }}
            onBlur={() => { if (dirty.current.progress !== undefined) save(); }} />
          <select className="inp" aria-label="Thread" value={it.collectionId ?? ''} onChange={(e) => save({ collectionId: e.target.value || null })}>
            <option value="">Không thread</option>
            {threads.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          {site && <MenuItem onSelect={() => onSite(site.id)}>{site.name}</MenuItem>}
          <label className="check">
            <input type="checkbox" checked={it.postToDiscord && !it.secret} disabled={it.secret} onChange={(e) => save({ postToDiscord: e.target.checked })} />
            <span className="mu">{target(it, ctx)}</span>
          </label>
          {it.sources.length > 0 && (
            <details>
              <summary>Nguồn gốc</summary>
              {it.sources.map((s, i) => <pre key={i}>{s.origin} › {s.group}{'\n'}{s.raw}</pre>)}
            </details>
          )}
          <hr />
          <MenuItem onSelect={() => save({ archived: !it.archived })}>{it.archived ? 'Khôi phục' : 'Lưu trữ'}</MenuItem>
          <MenuItem danger onSelect={() => onDelete(it.id)}>Xoá</MenuItem>
        </Menu>
      </div>

      <input className="det-title" aria-label="Tiêu đề" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={onEnter(() => {})} />
      <div className="det-row">
        <input className="det-link" aria-label="Link" placeholder="Link" value={url} onChange={(e) => setUrlText(e.target.value)}
          onBlur={() => { if (url.trim() !== (it.url ?? '')) save((cur) => setUrl(cur, url, ctx.sites)); }} onKeyDown={onEnter(() => {})} />
        {it.url && <a className="more" href={it.url} target="_blank" rel="noreferrer noopener" aria-label="Mở link">↗</a>}
      </div>
      {it.code && <div className="dim">{it.code}</div>}

      {row('person', 'people', it.people, ctx.people, onPerson)}
      {row('tag', 'tags', it.tags, ctx.tags)}
      {it.type === 'watch' && (
        <button type="button" className="chip" aria-label="Trạng thái" onClick={() => save({ status: nextStatus(it.status) })}>{it.status ?? '—'}</button>
      )}

      <textarea className="note" aria-label="Ghi chú" placeholder="Ghi chú" value={note}
        onChange={(e) => { setNote(e.target.value); dirty.current = { ...dirty.current, note: e.target.value }; }}
        onBlur={() => { if (dirty.current.note !== undefined) save(); }} />
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
