import { memo, useState } from 'react';
import { rowMark, titleOf } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';

export const ICON: Record<Item['kind'], string> = { video: '▶', film: '🎬', code: '#', query: '🔎', note: '✎', folder: '📁', site: '🌐' };
export const KIND_NAME: Record<Item['kind'], string> = { video: 'Video', film: 'Phim', code: 'Mã', query: 'Tìm sau', note: 'Ghi chú', folder: 'Thư mục', site: 'Site' };

type Props = { items: Item[]; ctx: Ctx; selId: string | null; onSelect: (id: string) => void; selected?: Set<string>; onToggle?: (id: string) => void };

const PAGE = 200;

/** Renders 200 rows, "xem thêm 200" for more. Parent passes a changing `key` to reset the count.
 *  With `onToggle` the rows become multi-select checkboxes instead of opening one at a time. */
export default memo(function ItemList({ items, ctx, selId, onSelect, selected, onToggle }: Props) {
  const [n, setN] = useState(PAGE);
  if (!items.length) return null;
  return (
    <div>
      {items.slice(0, n).map((it) => {
        const mark = rowMark(it);
        return (
          <button key={it.id} type="button" className={'row' + (mark === 'done' ? ' done' : '') + (it.id === selId ? ' sel' : '') + (selected?.has(it.id) ? ' sel' : '')} onClick={onToggle ? () => onToggle(it.id) : () => onSelect(it.id)}>
            {onToggle && (
              <input type="checkbox" checked={selected?.has(it.id) ?? false} onChange={(e) => { e.stopPropagation(); onToggle(it.id); }} onClick={(e) => e.stopPropagation()} aria-label={titleOf(it)} />
            )}
            {mark === 'watching' && <span className="mark" role="img" aria-label="Đang xem" />}
            <span className="t"><span>{titleOf(it)}</span></span>
          </button>
        );
      })}
      {items.length > n && <button type="button" className="btn" onClick={() => setN(n + PAGE)}>Thêm</button>}
    </div>
  );
});

export function GroupRow({ name, n, onClick }: { name: string; n?: number; onClick: () => void }) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="t"><span>{name}</span></span>
      {n != null && <span className="r">{n}</span>}
    </button>
  );
}
