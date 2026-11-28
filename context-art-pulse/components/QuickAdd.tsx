import { useMemo, useState } from 'react';
import { commit, cycleKind, cycleThread, destText, existingMap, hiddenPeople, preview, threadIndex, type PreviewLine, type QuickCtx } from '@/lib/quickadd';
import { visible } from '@/lib/mode';
import { live } from '@/lib/selectors';
import type { Kind } from '@/lib/parse';
import type { Collection, Item, Site } from '@/lib/types';
import Menu, { MenuItem } from './Menu';
import { KIND_NAME } from './ItemList';

type Props = { items: Item[]; sites: Map<string, Site>; collections: Map<string, Collection>; adult: boolean; onClose: () => void; onOpen: (id: string) => void };

const kindName = (k: Kind) => (k === 'person' ? 'Diễn viên' : KIND_NAME[k]);

export default function QuickAdd({ items, sites, collections, adult, onClose, onOpen }: Props) {
  const [text, setText] = useState('');
  const [watchLater, setWatchLater] = useState(true);
  const [adult18, setAdult18] = useState(false);
  const [kinds, setKinds] = useState(new Map<string, Kind>());
  const [threads, setThreads] = useState(new Map<string, string | null>()); // chip choice per line; null = không thread
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const existing = useMemo(() => existingMap(items), [items]);
  const hidden = useMemo(() => hiddenPeople(items), [items, adult]);
  const threadIdx = useMemo(() => threadIndex(items.filter((i) => visible(i) && live(i))), [items, adult]);
  const lastThread = useMemo(() => {
    try { return localStorage.getItem('ap.lastThread'); } catch { return null; }
  }, []);
  const ctx: QuickCtx = { mode: adult ? 'adult' : 'sfw', watchLater, adult18, existing, sites, kinds, hiddenPeople: hidden, threads: threadIdx, lastThread };
  const lines = preview(text, ctx);

  const tap = (l: PreviewLine) => setKinds(new Map(kinds).set(l.draft.sources[0].raw, cycleKind(l, ctx).draft.kind));
  const pick = (l: PreviewLine) => { const k = l.draft.sources[0].raw; return threads.has(k) ? threads.get(k)! : l.collectionId; };
  const tapThread = (l: PreviewLine) => {
    const chosen = pick(l);
    setThreads(new Map(threads).set(l.draft.sources[0].raw, cycleThread({ ...l, collectionId: chosen }).collectionId));
  };
  async function save() {
    if (busy || !lines.length) return;
    setBusy(true);
    try {
      const saved = lines.map((l) => ({ ...l, collectionId: pick(l) }));
      const ids = await commit(saved);
      const chosen = saved.find((l) => l.collectionId)?.collectionId;
      if (chosen) { try { localStorage.setItem('ap.lastThread', chosen); } catch { /* ignore */ } }
      onClose();
      const one = saved.length === 1 ? ids[0] ?? saved[0].existingId : undefined;
      if (one) onOpen(one);
    } catch { setErr('Không lưu được, thử lại.'); setBusy(false); }
  }
  const threadChip = (l: PreviewLine) => {
    const chosen = pick(l);
    const name = chosen ? collections.get(chosen)?.name : null;
    return <button type="button" className="chip" onClick={() => tapThread(l)}>{name ?? '—'}</button>;
  };
  // full destination sentence, used as the mark's aria-label and the menu's line
  const destSentence = (l: PreviewLine) => {
    if (l.dest === 'Đã có') {
      const ex = byId.get(l.existingId!);
      // never echo an NSFW/secret title the current mode hides
      return ex && visible(ex) ? `Đã có: “${ex.fetchedTitle || ex.title}”` : 'Đã có';
    }
    if (l.dest === 'Hộp thư') return `Hộp thư · ${l.reason}`;
    return destText(l, ctx.mode).replace(/^→ /, '');
  };

  return (
    <div className="modal fade" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="qa" role="dialog" aria-label="Thêm nhanh">
        <div className="hd"><b style={{ fontSize: 19 }}>Thêm</b><button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button></div>
        <textarea className="note" autoFocus aria-label="Các dòng cần thêm" value={text} placeholder="Dán link…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }} />
        <div className="acts" style={{ margin: '8px 0' }}>
          <button type="button" className="chip" aria-pressed={watchLater} onClick={() => setWatchLater(!watchLater)}>Sẽ xem</button>
          {adult && <button type="button" className="chip" aria-pressed={adult18} onClick={() => setAdult18(!adult18)}>18+</button>}
        </div>
        {lines.map((l, i) => {
          const warn = l.dest === 'Đã có' || l.dest === 'Hộp thư';
          const sentence = destSentence(l);
          const meta = [...l.draft.people, ...l.draft.tags, l.nsfwBySite ? '18+' : ''].filter(Boolean).join(' · ');
          return (
            <div key={i} className="prev">
              {warn && <span className="mark qa-warn" role="img" aria-label={sentence} />}
              <span className="qa-t">{l.draft.kind === 'person' ? l.draft.people[0] : l.draft.title}</span>
              {l.threads.length > 0 && threadChip(l)}
              <Menu label="Tuỳ chọn dòng">
                <MenuItem onSelect={() => tap(l)}>{kindName(l.draft.kind)}</MenuItem>
                <div className="mu">{sentence}</div>
                {meta && <div className="mu">{meta}</div>}
              </Menu>
            </div>
          );
        })}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="acts stick" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Huỷ</button>
          <button type="button" className="btn pri" disabled={busy || !lines.length} onClick={save}>Lưu</button>
        </div>
      </div>
    </div>
  );
}
