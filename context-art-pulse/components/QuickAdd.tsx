import { useMemo, useState } from 'react';
import { commit, cycleKind, destText, existingMap, hiddenPeople, preview, type PreviewLine, type QuickCtx } from '@/lib/quickadd';
import { visible } from '@/lib/mode';
import type { Kind } from '@/lib/parse';
import type { Item, Site } from '@/lib/types';
import { ICON, KIND_NAME } from './ItemList';

type Props = { items: Item[]; sites: Map<string, Site>; adult: boolean; onClose: () => void; onOpen: (id: string) => void };

const icon = (k: Kind) => (k === 'person' ? '👤' : ICON[k]);
const kindName = (k: Kind) => (k === 'person' ? 'Người' : KIND_NAME[k]);

export default function QuickAdd({ items, sites, adult, onClose, onOpen }: Props) {
  const [text, setText] = useState('');
  const [watchLater, setWatchLater] = useState(true);
  const [adult18, setAdult18] = useState(false);
  const [kinds, setKinds] = useState(new Map<string, Kind>());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const existing = useMemo(() => existingMap(items), [items]);
  const hidden = useMemo(() => hiddenPeople(items), [items, adult]);
  const ctx: QuickCtx = { mode: adult ? 'adult' : 'sfw', watchLater, adult18, existing, sites, kinds, hiddenPeople: hidden };
  const lines = preview(text, ctx);

  const tap = (l: PreviewLine) => setKinds(new Map(kinds).set(l.draft.sources[0].raw, cycleKind(l, ctx).draft.kind));
  async function save() {
    if (busy || !lines.length) return;
    setBusy(true);
    try {
      const ids = await commit(lines);
      onClose();
      const one = lines.length === 1 ? ids[0] ?? lines[0].existingId : undefined;
      if (one) onOpen(one);
    } catch { setErr('Không lưu được, thử lại.'); setBusy(false); }
  }
  const dest = (l: PreviewLine) => {
    if (l.dest === 'Đã có') {
      const ex = byId.get(l.existingId!);
      // never echo an NSFW/secret title the current mode hides
      const name = ex && visible(ex) ? `“${ex.fetchedTitle || ex.title}”` : 'một mục đang ẩn';
      return <span style={{ color: 'var(--orange)' }}>Đã có: {name} → gộp nguồn</span>;
    }
    if (l.dest === 'Hộp thư') return <span style={{ color: 'var(--orange)' }}>→ Hộp thư · {l.reason}</span>;
    return <span className="st">{destText(l, ctx.mode)}</span>;
  };

  return (
    <div className="modal fade" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="qa" role="dialog" aria-label="Thêm nhanh">
        <div className="hd"><b style={{ fontSize: 19 }}>Thêm</b><button type="button" className="x" aria-label="Đóng" onClick={onClose}>×</button></div>
        <div className="mu" style={{ fontSize: 14, margin: '6px 0 12px' }}>Mỗi dòng 1 mục: <code>link - tên, mô tả</code> · <code>SSIS-698</code> · tên phim · tên người</div>
        <textarea className="note" autoFocus aria-label="Các dòng cần thêm" value={text} placeholder={'https://example.com/v/abc - Jane Roe, tag\nMidsommar\nABC-123'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }} />
        <div className="acts" style={{ margin: '8px 0' }}>
          <label className="check"><input type="checkbox" checked={watchLater} onChange={(e) => setWatchLater(e.target.checked)} />Sẽ xem</label>
          {adult
            ? <label className="check"><input type="checkbox" checked={adult18} onChange={(e) => setAdult18(e.target.checked)} />18+</label>
            : <span className="dim check" style={{ fontSize: 14 }}>Chế độ SFW: lưu là SFW</span>}
        </div>
        {lines.map((l, i) => (
          <div key={i} className="prev">
            <button type="button" className="chip" title="Đổi loại" onClick={() => tap(l)}>{icon(l.draft.kind)} {kindName(l.draft.kind)}</button>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{l.draft.kind === 'person' ? l.draft.people[0] : l.draft.title}</div>
              <div className="mu" style={{ fontSize: 14 }}>{[...l.draft.people, ...l.draft.tags, l.nsfwBySite ? '18+ (site)' : ''].filter(Boolean).join(' · ')}</div>
              <div style={{ fontSize: 14 }}>{dest(l)}</div>
            </div>
          </div>
        ))}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="acts stick" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Huỷ</button>
          <button type="button" className="btn pri" disabled={busy || !lines.length} onClick={save}>Lưu <kbd>⌘↵</kbd></button>
        </div>
      </div>
    </div>
  );
}
