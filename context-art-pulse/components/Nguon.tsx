import { useEffect, useMemo, useState } from 'react';
import * as mode from '@/lib/mode';
import { update } from '@/lib/local';
import { deleteThreadStored, mergeSiteStored } from '@/lib/triage';
import { archivedItems, channelSummary, siteItems, sourceSummary, threadItems, type SourceRow } from '@/lib/selectors';
import { fold } from '@/lib/fold';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import ItemList from './ItemList';
import Vault from './Vault';
import BulkBar from './BulkBar';

type Props = {
  items: Item[]; ctx: Ctx; siteId: string | null; onSite: (id: string) => void; adult: boolean; vaultOpen: boolean;
  selId: string | null; onSelect: (id: string) => void;
  channel: string | null; onChannel: (id: string) => void;
  thread: string | null; onThread: (id: string) => void;
};

/** Nguồn space: Discord channel → thread pages (bulk edit), folders, sites (top 12 then "tất cả"), a site's page (Gộp vào…), Lưu trữ, and the 🔒 Két entry in 18+. `items` are already mode-visible. */
export default function Nguon({ items, ctx, siteId, onSite, adult, vaultOpen, selId, onSelect, channel, onChannel, thread, onThread }: Props) {
  const [all, setAll] = useState(false);
  const [archOpen, setArchOpen] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeFilter, setMergeFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);

  const sites = useMemo(() => [...ctx.sites.values()], [ctx.sites]);
  const sum = useMemo(() => sourceSummary(items, sites, all ? Infinity : 12), [items, sites, all]);
  const channels = useMemo(() => channelSummary(items, ctx.collections), [items, ctx.collections]);
  const arch = useMemo(() => archivedItems(items), [items]);
  const liveSites = useMemo(() => [...ctx.sites.values()].filter((s) => !s.deletedAt && !s.mergedInto), [ctx.sites]);
  const allThreads = useMemo(() => channels.flatMap((c) => c.threads.map((t) => ({ colId: t.colId, label: `${c.channel} › ${t.name}` }))), [channels]);
  const endSelect = () => { setSelected(new Set()); setSelectMode(false); };
  // ponytail: native prompt/confirm, like Gộp vào; a custom dialog when it feels off on the phone
  const rename = (table: 'sites' | 'collections', id: string, old: string) => {
    const name = prompt('Tên mới', old)?.trim();
    if (name && name !== old) void update(table, id, (r) => ({ ...r, name }));
  };
  useEffect(endSelect, [thread]); // a new thread page starts unselected

  if (vaultOpen && adult) return <Vault items={items} onClose={mode.closeVault} {...{ ctx, selId, onSelect }} />;

  // ---- Site page ----
  if (siteId) {
    const s = ctx.sites.get(siteId);
    return (
      <div className="fade">
        <button type="button" className="back" onClick={() => onSite('')}>← Nguồn</button>
        <h2 style={{ margin: '0 0 4px' }}>{s?.name ?? siteId}</h2>
        {s && s.domains.length > 0 && <div className="mu" style={{ fontSize: 14 }}>{s.domains.join(', ')}</div>}
        {merging ? (
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => setMerging(false)}>← Quay lại</button>
            <h3 className="sec" style={{ marginTop: 8 }}><span>Gộp “{s?.name ?? siteId}” vào…</span></h3>
            <input className="inp" style={{ maxWidth: 400 }} placeholder="Lọc site…" value={mergeFilter} onChange={(e) => setMergeFilter(e.target.value)} />
            {liveSites.filter((x) => x.id !== siteId && fold(x.name).includes(fold(mergeFilter))).map((x) => (
              <button key={x.id} type="button" className="row" style={{ marginTop: 6 }} onClick={() => {
                if (!confirm(`Gộp “${s?.name ?? siteId}” vào “${x.name}”?`)) return;
                void mergeSiteStored(x.id, siteId).then(() => { setMerging(false); onSite(''); });
              }}>
                <span className="ic" aria-hidden>🌐</span>
                <span className="t"><span>{x.name}</span></span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <ItemList key={siteId} items={siteItems(items, siteId)} ctx={ctx} selId={selId} onSelect={onSelect} empty="Chưa có mục nào." />
            <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
              {s && <button type="button" className="btn" onClick={() => rename('sites', s.id, s.name)}>Đổi tên</button>}
              <button type="button" className="btn" onClick={() => setMerging(true)}>Gộp vào…</button>
            </div>
          </>
        )}
      </div>
    );
  }

  // ---- Channel page ----
  if (channel) {
    const chThreads = channels.find((c) => c.channel === channel);
    return (
      <div className="fade">
        <button type="button" className="back" onClick={() => onChannel('')}>← Nguồn</button>
        <h2 style={{ margin: '0 0 4px' }}>{channel}</h2>
        {chThreads?.threads.length ? chThreads.threads.map((t) => (
          <button key={t.colId} type="button" className="row" onClick={() => onThread(t.colId)}>
            <span className="ic" aria-hidden>🧵</span>
            <span className="t"><span>{t.name}</span></span>
            <span className="r">{t.n} link</span>
          </button>
        )) : <div className="empty">Chưa có thread nào.</div>}
      </div>
    );
  }

  // ---- Thread page ----
  if (thread) {
    const col = ctx.collections.get(thread);
    const tis = threadItems(items, thread);
    const list = { ctx, selId, onSelect };
    return (
      <div className="fade">
        <button type="button" className="back" onClick={() => (col?.channel ? onChannel(col.channel) : onThread(''))}>← {col?.channel || 'Nguồn'}</button>
        <h2 style={{ margin: '0 0 4px' }}>{col?.name ?? thread}</h2>
        <div className="acts" style={{ marginBottom: 8 }}>
          <button type="button" className="btn" onClick={() => (selectMode ? endSelect() : setSelectMode(true))}>{selectMode ? 'Huỷ chọn' : 'Chọn'}</button>
          {col && <button type="button" className="btn" onClick={() => rename('collections', col.id, col.name)}>Đổi tên</button>}
          {col && <button type="button" className="btn warn" onClick={() => {
            if (!confirm(`Xoá thread “${col.name}”? Các link vẫn giữ, chỉ bỏ khỏi thread.`)) return;
            void deleteThreadStored(col.id).then(() => (col.channel ? onChannel(col.channel) : onThread('')));
          }}>Xoá thread</button>}
        </div>
        <ItemList key={thread} items={tis} {...list} selected={selected} onToggle={selectMode ? (id) => setSelected((s) => { const n = new Set(s); n.delete(id) || n.add(id); return n; }) : undefined} />
        <BulkBar ids={[...selected]} items={tis} ctx={ctx} threads={allThreads.filter((t) => t.colId !== thread)} onDone={endSelect} />
      </div>
    );
  }

  // ---- Archived list page ----
  if (archOpen) {
    return (
      <div className="fade">
        <button type="button" className="back" onClick={() => setArchOpen(false)}>← Nguồn</button>
        <h2 style={{ margin: '0 0 4px' }}>🗄 Lưu trữ</h2>
        <ItemList key="archived" items={arch} ctx={ctx} selId={selId} onSelect={onSelect} empty="Không có mục nào được lưu trữ." />
      </div>
    );
  }

  // ---- Main Nguon list ----
  const row = ({ site, n, inbox }: SourceRow) => (
    <button key={site.id} type="button" className="row" onClick={() => onSite(site.id)}>
      <span className="ic" aria-hidden>{site.folder ? '📁' : '🌐'}</span>
      <span className="t"><span>{site.name}</span><span className="meta">{site.domains.join(', ') || '—'}</span></span>
      <span className="r">{n} link{inbox > 0 && <span className="pend"> · ⏳ {inbox}</span>}</span>
    </button>
  );
  const chRow = ({ channel: ch, threads, total }: { channel: string; threads: { colId: string; name: string; n: number }[]; total: number }) => (
    <button key={ch} type="button" className="row" onClick={() => onChannel(ch)}>
      <span className="ic" aria-hidden>💬</span>
      <span className="t"><span>{ch}</span></span>
      <span className="r">{total} link</span>
    </button>
  );
  return (
    <div className="fade">
      {adult && <button type="button" className="btn" onClick={mode.openVault}>🔒 Két</button>}
      <h3 className="sec"><span>Thread · {channels.length}</span></h3>
      {channels.length ? channels.map(chRow) : <div className="empty">Trống</div>}
      <h3 className="sec"><span>Thư mục · {sum.folders.length}</span></h3>
      {sum.folders.length ? sum.folders.map(row) : <div className="empty">Trống</div>}
      <h3 className="sec">
        <span>Site · {sum.total}</span>
        {sum.total > 12 && <button type="button" onClick={() => setAll(!all)}>{all ? 'thu gọn' : `tất cả ${sum.total} ›`}</button>}
      </h3>
      {sum.sites.length ? sum.sites.map(row) : <div className="empty">Trống</div>}
      {arch.length > 0 && (
        <button type="button" className="row" style={{ marginTop: 16 }} onClick={() => setArchOpen(true)}>
          <span className="ic" aria-hidden>🗄</span>
          <span className="t"><span>Lưu trữ</span></span>
          <span className="r">{arch.length} mục</span>
        </button>
      )}
    </div>
  );
}
