'use client';
import { useMemo } from 'react';
import type { Store } from '@/lib/views';
import { diary, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import Stars from './Stars';
import './Diary.css';

type Props = { store: Store; selectedId?: string; onOpen(id: string): void };


/** Month label from 'YYYY-MM': 'THÁNG 11 · 2026'. The undated group is 'TRƯỚC ĐÓ'. */
export function monthLabel(month: string): string {
  if (!month) return 'TRƯỚC ĐÓ';
  const m = Number(month.slice(5, 7));
  const yr = month.slice(0, 4);
  return 'THÁNG ' + m + ' · ' + yr;
}

/** Đã xem diary: month groups, row = two-digit day · title · ↻ · stars. */
export default function Diary({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const groups = useMemo(() => diary(store, visible), [store, mode]);
  return (
    <div className="dia">
      {groups.map((g) => (
        <div key={g.month || 'earlier'} className="dia-group">
          <span className="label dia-month">{monthLabel(g.month)}</span>
          <div className="rows">
            {g.rows.map(({ log, item }) => {
              const day = log ? log.watchedOn.slice(8, 10) : '';
              const rewatch = !!log?.rewatch;
              const rating = log ? (log.rating ?? item.rating) : item.rating;
              return (
                <button
                  key={item.id + (log?.id ?? '')}
                  type="button"
                  className="row dia-row"
                  aria-current={selectedId === item.id ? 'true' : undefined}
                  onClick={() => onOpen(item.id)}
                >
                  <span className="dia-day">{day}</span>
                  <span className="t">{titleOf(item)}</span>
                  {rewatch && <span className="dia-re" aria-label="↻">↻</span>}
                  <Stars value={rating} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}