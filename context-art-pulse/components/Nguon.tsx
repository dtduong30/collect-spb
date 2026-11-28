import { useEffect, useMemo, useState } from 'react';
import * as mode from '@/lib/mode';
import { update } from '@/lib/local';
import { deleteThreadStored, mergeSiteStored } from '@/lib/triage';
import { archivedItems, channelSummary, siteItems, sourceSummary, threadItems, type SourceRow } from '@/lib/selectors';
import { fold } from '@/lib/fold';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import ItemList, { GroupRow } from './ItemList';
import Vault from './Vault';
import BulkBar from './BulkBar';
import Menu, { MenuItem } from './Menu';

type Props = {
  items: Item[]; ctx: Ctx; siteId: string | null; onSite: (id: string) => void; adult: boolean; vaultOpen: boolean;
  selId: string | null; onSelect: (id: string) => void;
  channel: string | null; onChannel: (id: string) => void;
  thread: string | null; onThread: (id: string) => void;
};

/** Nguồn space: Discord channel → thread pages (bulk edit), folders, sites (top 12 then "tất cả"), a site's page (Gộp vào…), Lưu trữ, and the Két entry in 18+. `items` are already mode-visible. */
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
        <div className="page-top">
          <button type="button" className="back" onClick={() => onSite('')}>← Nguồn</button>
          <Menu label="Thêm thao tác">
            {s && <MenuItem onSelect={() => rename('sites', s.id, s.name)}>Đổi tên</MenuItem>}
            <MenuItem onSelect={() => setMerging(true)}>Gộp vào…</MenuItem>
          </Menu>
        </div>
        <h2 style={{ margin: '0 0 4px' }}>{s?.name ?? siteId}</h2>
        {merging ? (
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => setMerging(false)}>← Quay lại</button>
            <h3 className="sec" style={{ marginTop: 8 }}><span>Gộp “{s?.name ?? siteId}” vào…</span></h3>
            <input className="inp" style={{ maxWidth: 400 }} placeholder="Lọc" aria-label="Lọc site" value={mergeFilter} onChange={(e) => setMergeFilter(e.target.value)} />
            {liveSites.filter((x) => x.id !== siteId && fold(x.name).includes(fold(mergeFilter))).map((x) => (
              <GroupRow key={x.id} name={x.name} onClick={() => {
                if (!confirm(`Gộp “${s?.name ?? siteId}” vào “${x.name}”?`)) return;
                void mergeSiteStored(x.id, siteId).then(() => { setMerging(false); onSite(''); });
              }} />
            ))}
          </div>
        ) : (
          <>
            <ItemList key={siteId} items={siteItems(items, siteId)} ctx={ctx} selId={selId} onSelect={onSelect} />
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
        {chThreads?.threads.length ? chThreads.threads.map((t) => <GroupRow key={t.colId} name={t.name} n={t.n} onClick={() => onThread(t.colId)} />) : <div className="empty">Trống</div>}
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
        <div className="page-top">
          <button type="button" className="back" onClick={() => (col?.channel ? onChannel(col.channel) : onThread(''))}>← {col?.channel || 'Nguồn'}</button>
          <Menu label="Thêm thao tác">
            {col && <MenuItem onSelect={() => rename('collections', col.id, col.name)}>Đổi tên</MenuItem>}
            {col && <MenuItem danger onSelect={() => {
              if (!confirm(`Xoá thread “${col.name}”? Các link vẫn giữ, chỉ bỏ khỏi thread.`)) return;
              void deleteThreadStored(col.id).then(() => (col.channel ? onChannel(col.channel) : onThread('')));
            }}>Xoá thread</MenuItem>}
          </Menu>
        </div>
        <h2 style={{ margin: '0 0 4px' }}>{col?.name ?? thread}</h2>
        <div className="acts" style={{ marginBottom: 8 }}>
          <button type="button" className="btn" onClick={() => (selectMode ? endSelect() : setSelectMode(true))}>{selectMode ? 'Huỷ chọn' : 'Chọn'}</button>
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
        <h2 style={{ margin: '0 0 4px' }}>Lưu trữ</h2>
        <ItemList key="archived" items={arch} ctx={ctx} selId={selId} onSelect={onSelect} />
      </div>
    );
  }

  // ---- Main Nguon list ----
  const row = ({ site, n }: SourceRow) => <GroupRow key={site.id} name={site.name} n={n} onClick={() => onSite(site.id)} />;
  const chRow = ({ channel: ch, total }: { channel: string; total: number }) => <GroupRow key={ch} name={ch} n={total} onClick={() => onChannel(ch)} />;

  return (
    <div className="fade">
      {adult && <button type="button" className="btn" onClick={mode.openVault}>Két</button>}
      {channels.length > 0 && (
        <>
          <h3 className="sec">Thread</h3>
          {channels.map(chRow)}
        </>
      )}
      {sum.folders.length > 0 && (
        <>
          <h3 className="sec">Thư mục</h3>
          {sum.folders.map(row)}
        </>
      )}
      {sum.sites.length > 0 && (
        <>
          <h3 className="sec"><span>Site</span>{sum.total > 12 && <button type="button" onClick={() => setAll(!all)}>{all ? 'Thu gọn' : 'Tất cả'}</button>}</h3>
          {sum.sites.map(row)}
        </>
      )}
      {arch.length > 0 && <GroupRow name="Lưu trữ" n={arch.length} onClick={() => setArchOpen(true)} />}
      {!channels.length && !sum.folders.length && !sum.sites.length && arch.length === 0 && <div className="empty">Trống</div>}
    </div>
  );
}
