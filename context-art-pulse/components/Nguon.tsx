import { useMemo, useState } from 'react';
import * as mode from '@/lib/mode';
import { siteItems, sourceSummary, type SourceRow } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import ItemList from './ItemList';
import Vault from './Vault';

type Props = {
  items: Item[]; ctx: Ctx; siteId: string | null; onSite: (id: string) => void; adult: boolean; vaultOpen: boolean;
  selId: string | null; onSelect: (id: string) => void;
};

/** Nguồn space: folders, sites (top 12 then "tất cả"), a site's page, and the 🔒 Két entry in 18+. `items` are already mode-visible. */
export default function Nguon({ items, ctx, siteId, onSite, adult, vaultOpen, selId, onSelect }: Props) {
  const [all, setAll] = useState(false);
  const sites = useMemo(() => [...ctx.sites.values()], [ctx.sites]);
  const sum = useMemo(() => sourceSummary(items, sites, all ? Infinity : 12), [items, sites, all]);
  const list = { ctx, selId, onSelect };

  if (vaultOpen && adult) return <Vault items={items} onClose={mode.closeVault} {...list} />;
  if (siteId) {
    const s = ctx.sites.get(siteId);
    return (
      <div className="fade">
        <button type="button" className="back" onClick={() => onSite('')}>← Nguồn</button>
        <h2 style={{ margin: '0 0 4px' }}>{s?.name ?? siteId}</h2>
        {s && s.domains.length > 0 && <div className="mu" style={{ fontSize: 14 }}>{s.domains.join(', ')}</div>}
        <ItemList key={siteId} /* "xem thêm" count resets per site */ items={siteItems(items, siteId)} {...list} empty="Chưa có mục nào." />
      </div>
    );
  }
  const row = ({ site, n, inbox }: SourceRow) => (
    <button key={site.id} type="button" className="row" onClick={() => onSite(site.id)}>
      <span className="ic" aria-hidden>{site.folder ? '📁' : '🌐'}</span>
      <span className="t"><span>{site.name}</span><span className="meta">{site.domains.join(', ') || '—'}</span></span>
      <span className="r">{n} link{inbox > 0 && <span className="pend"> · ⏳ {inbox}</span>}</span>
    </button>
  );
  return (
    <div className="fade">
      {adult && <button type="button" className="btn" onClick={mode.openVault}>🔒 Két</button>}
      <h3 className="sec"><span>Thư mục · {sum.folders.length}</span></h3>
      {sum.folders.length ? sum.folders.map(row) : <div className="empty">Trống</div>}
      <h3 className="sec">
        <span>Site · {sum.total}</span>
        {sum.total > 12 && <button type="button" onClick={() => setAll(!all)}>{all ? 'thu gọn' : `tất cả ${sum.total} ›`}</button>}
      </h3>
      {sum.sites.length ? sum.sites.map(row) : <div className="empty">Trống</div>}
    </div>
  );
}
