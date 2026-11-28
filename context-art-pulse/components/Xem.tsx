import { useMemo, useState } from 'react';
import { homeSections, library, sortItems } from '@/lib/selectors';
import type { Item, Tag } from '@/lib/types';
import type { Ctx } from './App';
import Filters, { NO_FILTER, type F } from './Filters';
import ItemList, { GroupRow } from './ItemList';

type Props = { items: Item[]; tags: Tag[]; ctx: Ctx; selId: string | null; onSelect: (id: string) => void };

/** Xem space: home (3 sections of 5) or "Tất cả" with filters. `items` are already mode-visible. */
export default function Xem({ items, tags, ctx, selId, onSelect }: Props) {
  const [all, setAll] = useState(false);
  const [f, setF] = useState<F>(NO_FILTER);
  const [sort, setSort] = useState<'new' | 'az'>('new');
  const lib = useMemo(() => library(items), [items]);
  const h = useMemo(() => homeSections(items), [items]);
  const list = { ctx, selId, onSelect };
  const openAll = (status?: string) => { setF(status ? { ...NO_FILTER, status: [status] } : NO_FILTER); setAll(true); scrollTo(0, 0); };

  const base = useMemo(() => lib.filter((i) => (!f.status.length || f.status.includes(i.status ?? '')) && (!f.kind.length || f.kind.includes(i.kind))), [lib, f.status, f.kind]);
  const shown = useMemo(() => sortItems(base.filter((i) => f.tags.every((t) => i.tags.includes(t))), sort), [base, f.tags, sort]);

  if (!all) {
    const secs: [string, Item[], string?][] = [['Đang xem dở', h.doing, 'Đang xem'], ['Sẽ xem', h.next, 'Sẽ xem'], ['Mới thêm', h.recent]];
    if (lib.length === 0) return <div className="fade"><div className="empty">Trống</div></div>;
    return (
      <div className="fade">
        {secs.filter(([, arr]) => arr.length > 0).map(([title, arr, status]) => (
          <section key={title}>
            <h3 className="sec"><button type="button" onClick={() => openAll(status)}>{title}</button></h3>
            <ItemList items={arr} {...list} />
          </section>
        ))}
        <GroupRow name="Tất cả" n={lib.length} onClick={() => openAll()} />
      </div>
    );
  }

  return (
    <div className="fade">
      <button type="button" className="back" onClick={() => setAll(false)}>← Xem</button>
      <Filters base={base} tags={tags} f={f} setF={setF}>
        <button type="button" className="chip" aria-pressed={sort === 'az'} onClick={() => setSort(sort === 'az' ? 'new' : 'az')}>{sort === 'az' ? 'A–Z' : 'Mới nhất'}</button>
      </Filters>
      <ItemList key={JSON.stringify(f) + sort} items={shown} {...list} />
    </div>
  );
}
