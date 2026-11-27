import { useEffect, useMemo, useState } from 'react';
import { suggestPairs, tagId, type Suggestion } from '@/lib/names';
import { updateMany } from '@/lib/local';
import { visiblePeople } from '@/lib/mode';
import { addTagStored, archive, inboxGroups, keep, markPersonStored, mergeStored, restoreTriage, snapshotTriage } from '@/lib/triage';
import type { Item, Person, Tag } from '@/lib/types';
import type { Ctx } from './App';
import { ICON, KIND_NAME } from './ItemList';

const HELP: Record<string, string> = {
  'Cần bạn quyết': 'Nội dung nhạy cảm, bạn tự quyết giữ hay bỏ.',
  'Có phải tên người?': 'Mô tả có cụm giống tên diễn viên. Xác nhận để tạo người.',
  'Tiêu đề cần tìm': 'Tiêu đề bạn định tìm sau.',
  'Không rõ là gì': 'Dòng chữ không có link, mã hay tên rõ ràng.',
  'Link chưa có mô tả': 'Chỉ có link, không tên, không tag.',
};

const pairKey = (s: Suggestion) => s.kind + [s.a, s.b].sort().join();

type Props = { items: Item[]; vis: Item[]; people: Person[]; tags: Tag[]; ctx: Ctx };

// `items` = all rows (people suggestions use mode.visiblePeople on them); `vis` = mode-visible items.
export default function Inbox({ items, vis, people, tags, ctx }: Props) {
  const groups = useMemo(() => inboxGroups(vis), [vis]);
  const [reason, setReason] = useState<string | null>(null);
  // ponytail: session progress, resets when the tab unmounts; persist in meta if the author wants a running total.
  const [done, setDone] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<string[]>([]);
  const [nope, setNope] = useState<Set<string>>(new Set());
  const [flip, setFlip] = useState<Set<string>>(new Set()); // pairs whose winner the author swapped
  const [tagText, setTagText] = useState('');
  const [err, setErr] = useState('');
  const [undo, setUndo] = useState<{ ids: string[]; snap: ReturnType<typeof snapshotTriage> } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);
  const [undoText, setUndoText] = useState(''); // outlives `undo` so the bar fades out with its text

  const remaining = groups.reduce((n, g) => n + g.items.filter((i) => !done.has(i.id)).length, 0);
  const bar = (rest: number) => <div className="bar" role="progressbar" aria-valuenow={done.size} aria-valuemax={done.size + rest}><i style={{ width: `${done.size + rest ? (100 * done.size) / (done.size + rest) : 0}%` }} /></div>;

  // Pair scan (O(n²)) depends on people/tags only, so item edits never redo it; visibility + use counts are cheap passes below.
  const pairs = useMemo(() => [
    ...suggestPairs('person', people.filter((p) => !p.mergedInto && !p.deletedAt)),
    ...suggestPairs('tag', tags.filter((t) => !t.deletedAt && !t.mergedInto)),
  ], [people, tags]);
  // Merge suggestions only among people/tags of visible items (an NSFW name never shows in SFW).
  const sugs = useMemo(() => {
    const use = new Map<string, number>();
    for (const i of items) for (const id of [...i.people, ...i.tags]) use.set(id, (use.get(id) ?? 0) + 1);
    const shown = new Set([...visiblePeople(people, items).map((p) => p.id), ...vis.flatMap((i) => i.tags)]);
    return pairs
      .filter((s) => shown.has(s.a) && shown.has(s.b) && !nope.has(s.a + s.b))
      // winner = the more used name (tie: first); shown "loser → winner"; ⇄ flips it
      .map((s) => ((use.get(s.b) ?? 0) > (use.get(s.a) ?? 0) ? { ...s, a: s.b, b: s.a } : s))
      .map((s) => (flip.has(pairKey(s)) ? { ...s, a: s.b, b: s.a } : s));
  }, [pairs, items, vis, people, nope, flip]);

  const run = async (f: () => Promise<void>) => { try { await f(); setErr(''); return true; } catch { setErr('Không lưu được, thử lại.'); return false; } };
  // update() changes the stored row so a triage write never reverts a newer edit.
  const apply = (ids: string[], fn: (i: Item) => Item) => run(async () => {
    setDone((d) => new Set([...d, ...ids]));
    try { await updateMany('items', ids, fn); } catch (e) { setDone((d) => { const n = new Set(d); ids.forEach((id) => n.delete(id)); return n; }); throw e; } // all-or-nothing: nothing saved, so none are done
  });
  // Bulk action with an 8 s undo bar; a new bulk action replaces the pending bar.
  const bulk = (its: Item[], verb: string, fn: (i: Item) => Item) => {
    const snap = snapshotTriage(its), ids = its.map((i) => i.id);
    setUndo(null);
    return apply(ids, fn).then((ok) => { if (ok) { const text = `${verb} ${ids.length} mục`; setUndo({ ids, snap }); setUndoText(text); } });
  };
  // cleared before the write so a second tap does nothing; a failed restore brings the bar back
  const undoNow = () => {
    const u = undo;
    if (!u) return;
    setUndo(null);
    return run(async () => {
      await updateMany('items', u.ids, restoreTriage(u.snap));
      setDone((d) => { const n = new Set(d); u.ids.forEach((id) => n.delete(id)); return n; });
    }).then((ok) => { if (!ok) setUndo(u); });
  };

  const merge = (s: Suggestion) => run(() => mergeStored(s.kind, s.a, s.b));

  const g = reason ? groups.find((x) => x.reason === reason) : undefined;
  const queue = g ? g.items.filter((i) => !done.has(i.id)).sort((a, b) => skipped.indexOf(a.id) - skipped.indexOf(b.id)) : [];
  const cur = queue[0];

  const act = (k: 'keep' | 'later' | 'archive' | 'skip') => {
    if (!cur) return;
    if (k === 'skip') return setSkipped((s) => [...s.filter((x) => x !== cur.id), cur.id]);
    apply([cur.id], k === 'archive' ? archive : (i) => keep(i, { watchLater: k === 'later' }));
  };
  useEffect(() => {
    if (!cur) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return;
      const k = ({ g: 'keep', s: 'later', a: 'archive', ArrowRight: 'skip' } as const)[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (k) { e.preventDefault(); act(k); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  useEffect(() => { if (reason && !cur) setReason(null); }, [reason, cur]); // group emptied: back to the list

  if (cur) {
    const src = cur.sources[0];
    const maybe = cur.inbox === 'Có phải tên người?' ? cur.tags.map((id) => ctx.tags.get(id)).filter((t): t is Tag => !!t) : [];
    const name = (id: string) => ctx.people.get(id)?.name ?? id;
    return (
      <div>
        <button type="button" className="back" onClick={() => setReason(null)}>← Hộp thư</button>
        <div className="mu">{reason} · còn {queue.length} · <kbd>G</kbd> giữ <kbd>S</kbd> sẽ xem <kbd>A</kbd> lưu trữ <kbd>→</kbd> bỏ qua</div>
        {bar(remaining)}
        <div className="tri fade" key={cur.id}>
          <div className="dim" style={{ fontSize: 14 }}>
            {ICON[cur.kind]} {KIND_NAME[cur.kind]}{cur.siteId && ctx.sites.get(cur.siteId) ? ' · ' + ctx.sites.get(cur.siteId)!.name : ''}{cur.nsfw ? ' · 18+' : ''}
          </div>
          <h2>{cur.title || '(không tên)'}</h2>
          <div className="mu" style={{ fontSize: 14 }}>Tiêu đề lấy về: {cur.fetchedTitle ?? '—'}</div>
          {cur.url && <a href={cur.url} target="_blank" rel="noreferrer noopener">{cur.url}</a>}
          {src && <pre>{src.origin} › {src.group}{'\n'}{src.raw}</pre>}
          {(cur.people.length > 0 || cur.tags.length > 0) && (
            <div className="chips">
              {cur.people.map((id) => <span key={id} className="chip">👤 {name(id)}</span>)}
              {cur.tags.map((id) => <span key={id} className="chip">{ctx.tags.get(id)?.name ?? id}</span>)}
            </div>
          )}
          {maybe.length > 0 && (
            <div className="chips" style={{ marginTop: 8 }}>
              {maybe.map((t) => (
                <button key={t.id} type="button" className="btn pri" onClick={() => run(async () => {
                  setDone((d) => new Set(d).add(cur.id));
                  await markPersonStored(cur.id, t.name);
                })}>👤 “{t.name}” là người</button>
              ))}
            </div>
          )}
          <div className="acts">
            <button type="button" className="btn pri" onClick={() => act('keep')}>Giữ <kbd>G</kbd></button>
            <button type="button" className="btn" onClick={() => act('later')}>Giữ + Sẽ xem <kbd>S</kbd></button>
            <button type="button" className="btn" onClick={() => act('archive')}>Lưu trữ <kbd>A</kbd></button>
            <button type="button" className="btn" onClick={() => act('skip')}>Bỏ qua <kbd>→</kbd></button>
          </div>
          <input className="inp" style={{ marginTop: 12, maxWidth: 300 }} placeholder="Thêm tag, Enter…" value={tagText} onChange={(e) => setTagText(e.target.value)}
            onKeyDown={(e) => {
              const v = tagText.trim();
              if (e.key !== 'Enter' || !v || !tagId(v).slice(2)) return;
              run(async () => { await addTagStored(cur.id, v); setTagText(''); });
            }} />
          {err && <p className="err" role="alert">{err}</p>}
        </div>
      </div>
    );
  }

  const nameOf = (s: Suggestion, id: string) => (s.kind === 'person' ? ctx.people : ctx.tags).get(id)?.name ?? id;
  return (
    <div className="fade">
      <div className="mu">{remaining} mục chờ · đã xử lý {done.size}</div>
      {bar(remaining)}
      {err && <p className="err" role="alert">{err}</p>}
      {/* always mounted: the live region announces, and the bar fades out with its last text */}
      <div className={undo ? 'undo on' : 'undo'} role="status" aria-hidden={!undo}>{undoText} · <button type="button" className="btn" tabIndex={undo ? 0 : -1} onClick={undoNow}>Hoàn tác</button></div>
      {sugs.length > 0 && (
        <>
          <h3 className="sec"><span>Gộp trùng? · {sugs.length}</span></h3>
          {sugs.map((s) => (
            <div key={s.kind + s.a + s.b} className="ibox">
              <div className="hd">
                <span>{s.kind === 'person' ? 'Diễn viên' : 'Tag'}: <b>{nameOf(s, s.b)}</b> → <b>{nameOf(s, s.a)}</b> <span className="dim">(giống {Math.round(s.score * 100)}%)</span></span>
                <span className="acts">
                  <button type="button" className="btn" aria-label="Đổi chiều gộp" title="Đổi chiều gộp" onClick={() => setFlip((f) => { const n = new Set(f), k = pairKey(s); n.delete(k) || n.add(k); return n; })}>⇄</button>
                  <button type="button" className="btn pri" onClick={() => merge(s)}>Gộp</button>
                  <button type="button" className="btn" onClick={() => setNope((n) => new Set(n).add(s.a + s.b).add(s.b + s.a))}>Không</button>
                </span>
              </div>
            </div>
          ))}
        </>
      )}
      <h3 className="sec"><span>Theo lý do</span></h3>
      {groups.length === 0 && <div className="empty">Hộp thư trống 🎉</div>}
      {groups.map((x) => (
        <div key={x.reason} className="ibox">
          <div className="hd">
            <div><b>{x.reason}</b> <span className="mu">· {x.items.length}</span><div className="dim" style={{ fontSize: 14 }}>{HELP[x.reason] ?? ''}</div></div>
            <span className="acts">
              <button type="button" className="btn pri" onClick={() => { setSkipped([]); setReason(x.reason); }}>Phân loại từng mục</button>
              <button type="button" className="btn" onClick={() => bulk(x.items, 'Đã giữ', (i) => keep(i))}>Giữ hết</button>
              <button type="button" className="btn" onClick={() => bulk(x.items, 'Đã lưu trữ', archive)}>Lưu trữ hết</button>
            </span>
          </div>
          <details>
            <summary className="btn">▸ Lưu trữ theo site</summary>
            <div className="chips">
              {[...x.bySite].sort((a, b) => b[1].length - a[1].length).map(([sid, its]) => (
                <button key={sid} type="button" className="chip" onClick={() => bulk(its, 'Đã lưu trữ', archive)}>
                  {(sid && ctx.sites.get(sid)?.name) || 'Không có site'} · {its.length}
                </button>
              ))}
            </div>
          </details>
        </div>
      ))}
    </div>
  );
}
