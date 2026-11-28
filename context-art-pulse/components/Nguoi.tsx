import { useMemo } from 'react';
import { personGroups, personSummary } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import ItemList, { GroupRow } from './ItemList';

type Props = { items: Item[]; ctx: Ctx; personId: string | null; onPerson: (id: string) => void; adult: boolean; selId: string | null; onSelect: (id: string) => void };

/** Diễn viên space: list of people (count); a person's page groups their items by site. `items` are already mode-visible. */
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
        {groups.map((g) => (
          <section key={g.site.id}>
            <h3 className="sec"><span>{g.site.name}</span></h3>
            <ItemList items={g.items} {...list} />
          </section>
        ))}
      </div>
    );
  }
  return (
    <div className="fade">
      {summary.length > 0 ? (
        <>
          <h3 className="sec">Diễn viên</h3>
          {summary.map(({ person, n }) => <GroupRow key={person.id} name={person.name} n={n} onClick={() => onPerson(person.id)} />)}
        </>
      ) : (
        <div className="empty">Trống</div>
      )}
    </div>
  );
}
