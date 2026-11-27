import { useEffect, useMemo, useState } from 'react';
import { personId, suggestPairs, tagId, type Suggestion } from '@/lib/names';
import { db, write } from '@/lib/local';
import { visiblePeople } from '@/lib/mode';
import { addTag, archive, inboxGroups, keep, markPerson, mergeEntities } from '@/lib/triage';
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

/** A merged row points at its winner; follow one hop so new links never land on a tombstone. */
const live = <T extends Person | Tag>(m: Map<string, T>, id: string) => { const r = m.get(id); return r?.mergedInto ? m.get(r.mergedInto) : r; };

type Props = { items: Item[]; vis: Item[]; people: Person[]; tags: Tag[]; ctx: Ctx };

// `items` = all rows (people suggestions use mode.visiblePeople on them); `vis` = mode-visible items.
export default function Inbox({ items, vis, people, tags, ctx }: Props) {
  const groups = useMemo(() => inboxGroups(vis), [vis]);
  const [reason, setReason] = useState<string | null>(null);
  // ponytail: session progress, resets when the tab unmounts; persist in meta if the author wants a running total.
  const [done, setDone] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<string[]>([]);
  const [nope, setNope] = useState<Set<string>>(new Set());
  const [tagText, setTagText] = useState('');
  const [err, setErr] = useState('');

  const remaining = groups.reduce((n, g) => n + g.items.filter((i) => !done.has(i.id)).length, 0);
  const bar = (rest: number) => <div className="bar" role="progressbar" aria-valuenow={done.size} aria-valuemax={done.size + rest}><i style={{ width: `${done.size + rest ? (100 * done.size) / (done.size + rest) : 0}%` }} /></div>;

  // Merge suggestions only among people/tags of visible items (an NSFW name never shows in SFW).
  const sugs = useMemo(() => {
    const use = new Map<string, number>();
    for (const i of items) for (const id of [...i.people, ...i.tags]) use.set(id, (use.get(id) ?? 0) + 1);
    const visTags = new Set(vis.flatMap((i) => i.tags));
    const liveTags = tags.filter((t) => !t.deletedAt && !t.mergedInto && visTags.has(t.id));
    // ponytail: O(n²) pairs over a few hundred names; bucket by trigram if it ever lags.
    return [...suggestPairs('person', visiblePeople(people, items)), ...suggestPairs('tag', liveTags)]
      .filter((s) => !nope.has(s.a + s.b))
      // winner = the more used name (tie: first); shown "loser → winner"
      .map((s) => ((use.get(s.b) ?? 0) > (use.get(s.a) ?? 0) ? { ...s, a: s.b, b: s.a } : s));
  }, [items, vis, people, tags, nope]);

  const run = async (f: () => Promise<void>) => { try { await f(); setErr(''); } catch { setErr('Không lưu được, thử lại.'); } };
  // Read the stored row first so a triage write never reverts a newer edit.
  const apply = (ids: string[], fn: (i: Item) => Item) => run(async () => {
    setDone((d) => new Set([...d, ...ids]));
    for (const id of ids) { const cur = await db.items.get(id); if (cur) await write('items', fn(cur)); }
  });

  const merge = (s: Suggestion) => run(async () => {
    const t = s.kind === 'person' ? 'people' : 'tags';
    const [w, l] = await Promise.all([db[t].get(s.a), db[t].get(s.b)]);
    if (!w || !l) return;
    const affected = await db.items.where(t).equals(l.id).toArray(); // all rows, hidden NSFW/secret included
    const r = mergeEntities(s.kind, w, l, affected);
    for (const i of r.items) await write('items', i);
    await write(t, r.winner as Person & Tag);
    await write(t, r.loser as Person & Tag);
  });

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
                  const ex = live(ctx.people, personId(t.name));
                  const stored = await db.items.get(cur.id);
                  if (!stored) return;
                  const { item, person } = markPerson(stored, t.name, ex && !ex.deletedAt ? ex : undefined);
                  setDone((d) => new Set(d).add(cur.id));
                  if (person !== ex) await write('people', person);
                  await write('items', item);
                })}>👤 “{t.name}” là người</button>
              ))}
            </div>
          )}
          <input className="inp" style={{ marginTop: 12, maxWidth: 300 }} placeholder="Thêm tag, Enter…" value={tagText} onChange={(e) => setTagText(e.target.value)}
            onKeyDown={(e) => {
              const v = tagText.trim();
              if (e.key !== 'Enter' || !v || !tagId(v).slice(2)) return;
              const ex = live(ctx.tags, tagId(v));
              run(async () => {
                const stored = await db.items.get(cur.id);
                if (!stored) return;
                const r = addTag(stored, v, ex && !ex.deletedAt ? ex : undefined);
                if (r.tag) await write('tags', r.tag);
                await write('items', r.item);
                setTagText('');
              });
            }} />
          <div className="acts">
            <button type="button" className="btn pri" onClick={() => act('keep')}>Giữ <kbd>G</kbd></button>
            <button type="button" className="btn" onClick={() => act('later')}>Giữ + Sẽ xem <kbd>S</kbd></button>
            <button type="button" className="btn" onClick={() => act('archive')}>Lưu trữ <kbd>A</kbd></button>
            <button type="button" className="btn" onClick={() => act('skip')}>Bỏ qua <kbd>→</kbd></button>
          </div>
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
      {sugs.length > 0 && (
        <>
          <h3 className="sec"><span>Gộp trùng? · {sugs.length}</span></h3>
          {sugs.map((s) => (
            <div key={s.kind + s.a + s.b} className="ibox">
              <div className="hd">
                <span>{s.kind === 'person' ? 'Người' : 'Tag'}: <b>{nameOf(s, s.b)}</b> → <b>{nameOf(s, s.a)}</b> <span className="dim">(giống {Math.round(s.score * 100)}%)</span></span>
                <span className="acts">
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
              <button type="button" className="btn" onClick={() => apply(x.items.map((i) => i.id), (i) => keep(i))}>Giữ hết</button>
              <button type="button" className="btn" onClick={() => apply(x.items.map((i) => i.id), archive)}>Lưu trữ hết</button>
            </span>
          </div>
          <details>
            <summary>Lưu trữ theo site</summary>
            <div className="chips">
              {[...x.bySite].sort((a, b) => b[1].length - a[1].length).map(([sid, its]) => (
                <button key={sid} type="button" className="chip" onClick={() => apply(its.map((i) => i.id), archive)}>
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
