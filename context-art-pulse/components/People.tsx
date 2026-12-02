'use client';
import { useMemo } from 'react';
import type { Store } from '@/lib/views';
import { peopleList } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import './People.css';

type Props = { store: Store; selectedId?: string; onOpen(personId: string): void };

/** Diễn viên list: alphabetical by folded name, row = name … count. */
export default function People({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const list = useMemo(() => peopleList(store, visible), [store, mode]);
  return (
    <div className="ppl">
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