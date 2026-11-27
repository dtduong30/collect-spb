import { memo, useState } from 'react';
import { titleOf } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';

export const ICON: Record<Item['kind'], string> = { video: '▶', film: '🎬', code: '#', query: '🔎', note: '✎', folder: '📁', site: '🌐' };
export const KIND_NAME: Record<Item['kind'], string> = { video: 'Video', film: 'Phim', code: 'Mã', query: 'Tìm sau', note: 'Ghi chú', folder: 'Thư mục', site: 'Site' };

type Props = { items: Item[]; ctx: Ctx; selId: string | null; onSelect: (id: string) => void; empty?: string; selected?: Set<string>; onToggle?: (id: string) => void };

const PAGE = 200;

/** Renders 200 rows, "xem thêm 200" for more. Parent passes a changing `key` to reset the count.
 *  With `onToggle` the rows become multi-select checkboxes instead of opening one at a time. */
export default memo(function ItemList({ items, ctx, selId, onSelect, empty = 'Trống', selected, onToggle }: Props) {
  const [n, setN] = useState(PAGE);
  if (!items.length) return <div className="empty">{empty}</div>;
  return (
    <div>
      {items.slice(0, n).map((it) => {
        const meta = [
          it.people.map((p) => ctx.people.get(p)?.name).filter(Boolean).join(', '),
          it.code && it.kind !== 'code' ? it.code : '',
          (it.siteId && ctx.sites.get(it.siteId)?.name) || '',
          it.inbox ? '⏳ Hộp thư' : '',
          it.archived ? 'Lưu trữ' : '',
        ].filter(Boolean).join(' · ');
        return (
          <button key={it.id} type="button" className={'row' + (it.id === selId ? ' sel' : '') + (selected?.has(it.id) ? ' sel' : '')} onClick={onToggle ? () => onToggle(it.id) : () => onSelect(it.id)}>
            {onToggle && (
              <input type="checkbox" checked={selected?.has(it.id) ?? false} onChange={(e) => { e.stopPropagation(); onToggle(it.id); }} onClick={(e) => e.stopPropagation()} aria-label={titleOf(it)} />
            )}
            <span className="ic" aria-hidden>{ICON[it.kind]}</span>
            <span className="t">
              <span>{titleOf(it)}</span>
              {meta && <span className="meta">{meta}</span>}
            </span>
            <span className="r">
              {it.status && <span className="st">{it.status}</span>}
              {it.progress && ' ' + it.progress.slice(0, 14)}
              {it.nsfw && <span className="mu"> 18+</span>}
            </span>
          </button>
        );
      })}
      {items.length > n && <button type="button" className="btn" onClick={() => setN(n + PAGE)}>xem thêm {PAGE}</button>}
    </div>
  );
});
