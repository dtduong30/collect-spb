'use client';
import { useMemo, useState } from 'react';
import type { Store } from '@/lib/views';
import { peopleList } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { fold } from '@/lib/fold';
import './List.css';
import './People.css';

type Props = { store: Store; selectedId?: string; onOpen(personId: string): void };

/** Diễn viên list: alphabetical by folded name, row = name … count. */
export default function People({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const [q, setQ] = useState('');
  const all = useMemo(() => peopleList(store, visible), [store, mode]);
  const list = useMemo(() => {
    const n = fold(q.trim());
    return n ? all.filter(({ person: p }) => fold([p.name, ...p.aliases].join('\n')).includes(n)) : all;
  }, [all, q]);
  return (
    <div className="ppl">
      <div className="lst-top">
        <input className="lst-search" type="search" placeholder="Tìm" aria-label="Tìm trong Diễn viên" autoComplete="off"
          value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="rows">
        {list.map(({ person, n }) => (
          <button
            key={person.id}
            type="button"
            className="row"
            aria-current={selectedId === person.id ? 'true' : undefined}
            onClick={() => onOpen(person.id)}
          >
            <span className="t">{person.name}</span>
            <span className="ppl-n">{n}</span>
          </button>
        ))}
      </div>
    </div>
  );
}