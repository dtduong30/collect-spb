import { titleOf } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';

export const ICON: Record<Item['kind'], string> = { video: '▶', film: '🎬', code: '#', query: '🔎', note: '✎', folder: '📁', site: '🌐' };
export const KIND_NAME: Record<Item['kind'], string> = { video: 'Video', film: 'Phim', code: 'Mã', query: 'Tìm sau', note: 'Ghi chú', folder: 'Thư mục', site: 'Site' };

type Props = { items: Item[]; ctx: Ctx; selId: string | null; onSelect: (id: string) => void; empty?: string };

export default function ItemList({ items, ctx, selId, onSelect, empty = 'Trống' }: Props) {
  if (!items.length) return <div className="empty">{empty}</div>;
  return (
    <div>
      {items.map((it) => {
        const meta = [
          it.people.map((p) => ctx.people.get(p)?.name).filter(Boolean).join(', '),
          it.code && it.kind !== 'code' ? it.code : '',
          (it.siteId && ctx.sites.get(it.siteId)?.name) || '',
          it.inbox ? '⏳ Hộp thư' : '',
          it.archived ? 'Lưu trữ' : '',
        ].filter(Boolean).join(' · ');
        return (
          <button key={it.id} type="button" className={'row' + (it.id === selId ? ' sel' : '')} onClick={() => onSelect(it.id)}>
            <span className="ic" aria-hidden>{ICON[it.kind]}</span>
            <span className="t">
              <span>{titleOf(it)}</span>
              {meta && <span className="meta">{meta}</span>}
            </span>
            <span className="r">
              {it.status && <span className="st">{it.status}</span>}
              {it.progress && ' ' + it.progress.slice(0, 14)}
              {it.nsfw && <span className="err"> 18+</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
