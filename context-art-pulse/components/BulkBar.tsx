import { useEffect, useState } from 'react';
import { updateMany, write } from '@/lib/local';
import { addTag, archive, liveOrFree, markPerson, restoreFields, snapshotFields, type SnapshotKeys } from '@/lib/triage';
import { personId, tagId } from '@/lib/names';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';

type Thread = { colId: string; label: string };
type Props = { ids: string[]; items: Item[]; ctx: Ctx; threads: Thread[]; onDone: () => void };

const NONE = '__none';

/** Bulk edit for the selected rows of a thread page, with the 8 s undo bar Hộp thư uses. `items` = the rows on the page. */
export default function BulkBar({ ids, items, ctx, threads, onDone }: Props) {
  const [tagText, setTagText] = useState('');
  const [personText, setPersonText] = useState('');
  const [err, setErr] = useState('');
  const [undo, setUndo] = useState<{ ids: string[]; snap: ReturnType<typeof snapshotFields> } | null>(null);
  const [undoText, setUndoText] = useState(''); // outlives `undo` so the bar fades out with its text
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);

  // snapshot only the touched keys; update() reads each row fresh, so a newer edit to other fields survives both the action and its undo
  const bulk = async (verb: string, keys: SnapshotKeys, fn: (i: Item) => Item, before?: () => Promise<void>) => {
    const sel = items.filter((i) => ids.includes(i.id));
    if (!sel.length) return;
    const snap = snapshotFields(sel, keys);
    setUndo(null);
    try {
      await before?.();
      await updateMany('items', sel.map((i) => i.id), fn);
      setErr(''); setUndo({ ids: sel.map((i) => i.id), snap }); setUndoText(`${verb} ${sel.length} mục`);
      onDone();
    } catch { setErr('Không lưu được, thử lại.'); }
  };
  const undoNow = async () => {
    const u = undo;
    if (!u) return;
    setUndo(null);
    try { await updateMany('items', u.ids, restoreFields(u.snap)); } catch { setErr('Không hoàn tác được, thử lại.'); setUndo(u); }
  };

  const doTag = async () => {
    const name = tagText.trim();
    const ex = name && await liveOrFree((x) => ctx.tags.get(x), tagId(name));
    if (!name || ex === null) return; // merged into a dead tag: never resurrect it
    const { tag } = addTag(items[0], name, ex || undefined);
    const id = ex ? ex.id : tagId(name);
    setTagText('');
    return bulk('+ Tag', ['tags'], (i) => (i.tags.includes(id) ? i : { ...i, tags: [...i.tags, id] }), async () => { if (tag) await write('tags', tag); });
  };
  const doPerson = async () => {
    const name = personText.trim();
    const ex = name && await liveOrFree((x) => ctx.people.get(x), personId(name));
    if (!name || ex === null) return;
    const { person } = markPerson(items[0], name, ex || undefined);
    setPersonText('');
    return bulk('+ Diễn viên', ['people'], (i) => (i.people.includes(person.id) ? i : { ...i, people: [...i.people, person.id] }), async () => { if (!ex) await write('people', person); });
  };
  const setStatus = (v: string) => {
    const s = v === NONE ? null : (v as Item['status']);
    return bulk(s ? `Đặt “${s}” cho` : 'Bỏ trạng thái', ['status'], (i) => ({ ...i, status: s }));
  };
  const move = (colId: string) => bulk('Chuyển thread', ['collectionId'], (i) => ({ ...i, collectionId: colId }));

  return (
    <>
      {ids.length > 0 && (
        <div className="bulk">
          <b>Đã chọn {ids.length}</b>
          <input className="inp" placeholder="+ Tag…" aria-label="Thêm tag" value={tagText} onChange={(e) => setTagText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doTag(); } }} />
          <input className="inp" placeholder="+ Diễn viên…" aria-label="Thêm diễn viên" value={personText} onChange={(e) => setPersonText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doPerson(); } }} />
          <select className="inp" aria-label="Trạng thái" value="" onChange={(e) => e.target.value && setStatus(e.target.value)}>
            <option value="">Trạng thái…</option>
            {(['Sẽ xem', 'Đang xem', 'Đã xem'] as const).map((s) => <option key={s} value={s}>{s}</option>)}
            <option value={NONE}>Bỏ trạng thái</option>
          </select>
          <select className="inp" aria-label="Chuyển thread" value="" onChange={(e) => e.target.value && move(e.target.value)}>
            <option value="">Chuyển thread…</option>
            {threads.map((t) => <option key={t.colId} value={t.colId}>{t.label}</option>)}
          </select>
          <button type="button" className="btn warn" onClick={() => bulk('Đã lưu trữ', ['archived', 'inbox'], archive)}>Lưu trữ</button>
          {err && <span className="err" role="alert">{err}</span>}
        </div>
      )}
      <div className={undo ? 'undo on' : 'undo'} role="status" aria-hidden={!undo}>{undoText} · <button type="button" className="btn" tabIndex={undo ? 0 : -1} onClick={undoNow}>Hoàn tác</button></div>
    </>
  );
}
