import { useMemo } from 'react';
import { personGroups, personSummary } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import ItemList from './ItemList';

type Props = { items: Item[]; ctx: Ctx; personId: string | null; onPerson: (id: string) => void; adult: boolean; selId: string | null; onSelect: (id: string) => void };

/** Diễn viên space: grid of people (count, top 2 tags); a person's page groups their items by site. `items` are already mode-visible. */
export default function Nguoi({ items, ctx, personId, onPerson, adult, selId, onSelect }: Props) {
  const summary = useMemo(() => personSummary(items, ctx.people), [items, ctx.people]);
  const groups = useMemo(() => (personId ? personGroups(items, personId, ctx.sites) : []), [items, personId, ctx.sites]);
  const list = { ctx, selId, onSelect };

  if (personId) {
    const p = ctx.people.get(personId);
    return (
      <div className="fade">
        <button type="button" className="back" onClick={() => onPerson('')}>← Diễn viên</button>
        <h2 style={{ margin: '0 0 4px' }}>{p?.name ?? personId}</h2>
        {!groups.length && <div className="empty">Chưa có mục nào.</div>}
        {groups.map((g) => (
          <section key={g.site.id}>
            <h3 className="sec"><span>{g.site.name} · {g.items.length}</span></h3>
            <ItemList items={g.items} {...list} />
          </section>
        ))}
      </div>
    );
  }
  return (
    <div className="fade">
      <h3 className="sec"><span>Diễn viên · {summary.length}</span></h3>
      {!summary.length && <div className="empty">{!adult && [...ctx.people.values()].some((p) => !p.mergedInto && !p.deletedAt) ? 'Chưa có người nào ở chế độ SFW.' : 'Chưa có người nào.'}</div>}
      <div className="grid">
        {summary.map(({ person, n, tags }) => (
          <button key={person.id} type="button" className="card" onClick={() => onPerson(person.id)}>
            <span>{person.name}</span>
            <span className="meta">{n} mục{tags.length > 0 && ' · ' + tags.map((t) => ctx.tags.get(t)?.name ?? '').filter(Boolean).join(', ')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
