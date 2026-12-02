'use client';
import { useMemo, useState } from 'react';
import type { Store } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { years, yearStats } from '@/lib/stats';
import Stars from './Stars';
import './Stats.css';

type Props = { store: Store; onOpen(id: string): void };

function starLabel(h: number): string {
  const s = h / 2;
  const whole = Math.floor(s);
  const half = s - whole >= 0.5;
  const num = whole > 0 ? String(whole) : '';
  const halfStr = half ? '½' : '';
  return num ? num + halfStr + '★' : '½★';
}

export default function Stats({ store, onOpen }: Props) {
  const mode = useMode();
  const yrs = useMemo(() => years(store, visible), [store, mode]);
  const [sel, setSel] = useState<number | null>(yrs[0] ?? null);
  const year = sel;
  const stats = useMemo(() => yearStats(store, visible, year), [store, mode, year]);

  if (yrs.length === 0) {
    return (
      <div className="stats">
        <div className="stats-years" />
      </div>
    );
  }

  const maxMonth = Math.max(0, ...stats.byMonth);
  const maxStar = Math.max(0, ...stats.stars);
  const width = (n: number, max: number) => (max > 0 ? Math.round((n / max) * 1000) / 10 : 0);

  const tile = (lbl: string, n: number) => (
    <div key={lbl} className="tile stats-tile">
      <span className="num">{n}</span>
      <span className="lbl">{lbl}</span>
    </div>
  );

  const barRow = (label: string, n: number, max: number) => (
    <div key={label} className="stats-bar-row">
      <span className="label">{label}</span>
      <div className="stats-bar-track">
        <div className="stats-bar-fill" style={{ width: width(n, max) + '%' }} />
      </div>
      <span className="stats-bar-n">{n}</span>
    </div>
  );

  const textRow = (label: string, n: number) => (
    <div key={label} className="stats-text-row">
      <span className="t">{label + ' · ' + n}</span>
    </div>
  );

  const linkRow = (label: string, id: string, date: string) => (
    <button type="button" className="row stats-link" onClick={() => onOpen(id)}>
      <span className="t">{label}</span>
      <span className="n">{date.slice(8, 10)}/{date.slice(5, 7)}/{date.slice(0, 4)}</span>
    </button>
  );

  return (
    <div className="stats">
      <div className="stats-years">
        <button type="button" className={'chip' + (sel === null ? ' on' : '')} onClick={() => setSel(null)}>
          Tất cả
        </button>
        {yrs.map((y) => (
          <button key={y} type="button" className={'chip' + (sel === y ? ' on' : '')} onClick={() => setSel(y)}>
            {y}
          </button>
        ))}
      </div>
      <div className="stats-tiles">
        {tile('LƯỢT XEM', stats.watches)}
        {tile('PHIM', stats.films)}
        {tile('XEM LẠI', stats.rewatches)}
      </div>
      <div className="stats-grid">
        <section className="stats-sec">
          <span className="label">THÁNG</span>
          {stats.byMonth.map((n, i) => barRow('T' + (i + 1), n, maxMonth))}
        </section>
        <section className="stats-sec">
          <span className="label">SAO</span>
          {stats.stars.map((n, i) => barRow(starLabel(i + 1), n, maxStar))}
          {stats.avgRating != null && (
            <div className="stats-avg-row">
              <span className="label">TB</span>
              <Stars value={Math.round(stats.avgRating)} className="ro" />
            </div>
          )}
        </section>
        <section className="stats-sec">
          <span className="label">TAG</span>
          {stats.topTags.map((t) => textRow(t.name, t.n))}
        </section>
        <section className="stats-sec">
          <span className="label">DIỄN VIÊN</span>
          {stats.topPeople.map((p) => textRow(p.name, p.n))}
        </section>
        <section className="stats-sec">
          <span className="label">ĐẦU TIÊN</span>
          {stats.first && linkRow(stats.first.title, stats.first.itemId, stats.first.watchedOn)}
        </section>
        <section className="stats-sec">
          <span className="label">GẦN NHẤT</span>
          {stats.last && linkRow(stats.last.title, stats.last.itemId, stats.last.watchedOn)}
        </section>
      </div>
    </div>
  );
}
