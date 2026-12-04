'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '@/lib/views';
import { diary, matchesText, titleOf } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import Stars from './Stars';
import './List.css';
import './Diary.css';

type Props = { store: Store; selectedId?: string; onOpen(id: string): void };


/** Month label from 'YYYY-MM': 'THÁNG 11 · 2026'. The undated group is 'TRƯỚC ĐÓ'. */
export function monthLabel(month: string): string {
  if (!month) return 'TRƯỚC ĐÓ';
  const m = Number(month.slice(5, 7));
  const yr = month.slice(0, 4);
  return 'THÁNG ' + m + ' · ' + yr;
}

/** Đã xem diary: search box, month groups, row = two-digit day · title · ↻ · stars. */
export default function Diary({ store, selectedId, onOpen }: Props) {
  const mode = useMode();
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const h = () => setQ((el as unknown as { value: string }).value);
    el.addEventListener('input', h);
    return () => el.removeEventListener('input', h);
  }, []);
  const all = useMemo(() => diary(store, visible), [store, mode]);
  const groups = useMemo(
    () => all.map((g) => ({ ...g, rows: g.rows.filter(({ item }) => matchesText(item, q, store)) })).filter((g) => g.rows.length),
    [all, q, store],
  );
  return (
    <div className="dia">
      <div className="lst-top">
        <sakuga-input ref={inputRef} class="lst-search" placeholder="Tìm" />
      </div>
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
      {q.trim() && !groups.length && <p className="dia-none">Không thấy.</p>}
    </div>
  );
}
