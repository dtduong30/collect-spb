'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Store } from '@/lib/views';
import { useMode, visible } from '@/lib/mode';
import { dayEntries, heatmap, yearCards, yearStats, type HeatDay } from '@/lib/stats';
import './Stats.css';

type Props = { store: Store; onOpen(id: string): void };

const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const MONTH_X = ['1', '', '3', '', '5', '', '7', '', '9', '', '11', ''];
const STAR_X = ['½', '1', '', '2', '', '3', '', '4', '', '5'];

function cellClass(d: HeatDay, day: string | null): string {
  if (!d.inRange) return 'heat-cell out';
  const lvl = d.watches >= 3 ? ' w3' : d.watches === 2 ? ' w2' : d.watches === 1 ? ' w1' : d.added > 0 ? ' a' : '';
  return 'heat-cell' + lvl + (d.date === day ? ' sel' : '');
}

/** Month label per week column: the column that holds the 1st of a month. */
function monthLabels(heat: HeatDay[]): string[] {
  return Array.from({ length: heat.length / 7 }, (_, w) => {
    const first = heat.slice(w * 7, w * 7 + 7).find((d) => d.inRange && d.date.endsWith('-01'));
    return first ? 'T' + Number(first.date.slice(5, 7)) : '';
  });
}

export default function Stats({ store, onOpen }: Props) {
  const mode = useMode();
  const cards = useMemo(() => yearCards(store, visible), [store, mode]);
  const [sel, setSel] = useState<number | null>(cards[1]?.year ?? null);
  const [day, setDay] = useState<string | null>(null);
  const heatRef = useRef<HTMLDivElement>(null);

  const stats = useMemo(() => yearStats(store, visible, sel), [store, mode, sel]);
  const heat = useMemo(() => heatmap(store, visible, sel), [store, mode, sel]);
  const months = useMemo(() => monthLabels(heat), [heat]);

  const entries = useMemo(() => (day ? dayEntries(store, visible, day) : []), [store, day, mode]);

  // the rolling 12-month view ends today: start scrolled to the right end
  useEffect(() => {
    const el = heatRef.current;
    if (el) el.scrollLeft = sel === null ? el.scrollWidth : 0;
  }, [sel]);

  // heatmap roving tabindex: latest in-range day (for the single tab stop default)
  const lastInRange = useMemo(() => {
    for (let i = heat.length - 1; i >= 0; i--) if (heat[i].inRange) return heat[i].date;
    return null;
  }, [heat]);

  if (cards.length === 1 && cards[0].watches === 0 && cards[0].added === 0) {
    return <div className="stats"><p className="stats-empty">Chưa có gì để thống kê.</p></div>;
  }

  const card = cards.find((c) => c.year === sel) ?? cards[0];
  const pick = (y: number | null) => { setSel(y); setDay(null); };

  // focused tab-stop day: the selected day, else the latest in-range day
  const focusedDate = day ?? lastInRange;

  const onHeatKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const btn = target.closest<HTMLButtonElement>('[data-date]');
    if (!btn) return;
    const cur = btn.dataset.date!;
    const idx = heat.findIndex((d) => d.date === cur);
    if (idx < 0) return;
    let ni: number;
    switch (e.key) {
      // the grid flows by column (7 days per column): ←/→ is a week, ↑/↓ a day
      case 'ArrowLeft': ni = idx - 7; break;
      case 'ArrowRight': ni = idx + 7; break;
      case 'ArrowUp': ni = idx - 1; break;
      case 'ArrowDown': ni = idx + 1; break;
      case 'Home': ni = heat.findIndex((d) => d.inRange); break;
      case 'End': ni = lastInRange ? heat.findIndex((d) => d.date === lastInRange) : -1; break;
      default: return;
    }
    if (ni < 0 || ni >= heat.length || !heat[ni].inRange) return;
    e.preventDefault();
    const date = heat[ni].date;
    setDay(date);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`[data-date="${date}"]`);
    el?.focus();
  };

  const sum = (n: string | number, lbl: string) => (
    <div key={lbl} className="sum"><span className="num">{n}</span><span className="lbl">{lbl}</span></div>
  );

  const cols = (vals: number[], xs: string[], name: (i: number) => string) => {
    const max = Math.max(1, ...vals);
    return (
      <div className="cols" key={sel ?? 'all'}>
        {vals.map((n, i) => (
          <div key={i} className="col" title={`${name(i)}: ${n}`}>
            <span className="col-n">{n || ''}</span>
            <span className="col-track">
              <span className="col-bar" style={{ height: (n / max) * 100 + '%', ['--i' as string]: i }} />
            </span>
            <span className="col-x">{xs[i]}</span>
          </div>
        ))}
      </div>
    );
  };

  const named = (rows: { id: string; name: string; n: number }[]) =>
    rows.map((r) => (
      <div key={r.id} className="srow"><span className="t">{r.name}</span><span className="n">{r.n}</span></div>
    ));

  const link = (k: string, e: { itemId: string; title: string; watchedOn: string }) => (
    <button key={k} type="button" className="srow link" onClick={() => onOpen(e.itemId)}>
      <span className="k">{k}</span><span className="t">{e.title}</span><span className="n">{dmy(e.watchedOn)}</span>
    </button>
  );

  return (
    <div className="stats">
      <div className="stats-cards" role="radiogroup" aria-label="Năm">
        {cards.map((c) => (
          <button key={c.year ?? 'all'} type="button" role="radio" aria-checked={sel === c.year}
            className={'stats-card' + (sel === c.year ? ' on' : '')} onClick={() => pick(c.year)}>
            <span className="card-year">{c.year ?? 'Tất cả'}</span>
            <span className="card-line">{c.watches} xem · {c.added} thêm</span>
          </button>
        ))}
      </div>

      <div className="stats-sum">
        {sum(stats.watches, 'lượt xem')}
        {sum(stats.films, 'phim')}
        {sum(stats.rewatches, 'xem lại')}
        {stats.avgRating != null && sum('★' + (stats.avgRating / 2).toFixed(1), 'trung bình')}
        {sum(card.added, 'đã thêm')}
      </div>

      <section className="stats-sec">
        <div className="sec-head">
          <span className="label">Hoạt động</span>
          <span className="heat-legend" aria-hidden="true">
            ít <i /><i className="w1" /><i className="w2" /><i className="w3" /> nhiều
            <i className="a" /> chỉ thêm
          </span>
        </div>
        <div className="heat-area">
          <div className="heat-days" aria-hidden="true">
            <span /><span>T2</span><span /><span>T4</span><span /><span>T6</span><span /><span />
          </div>
          <div className="heat-wrap" ref={heatRef}>
            <div className="heat-months" aria-hidden="true">{months.map((m, i) => <span key={i}>{m}</span>)}</div>
            <div className="heat-grid" onKeyDown={onHeatKeyDown}>
              {heat.map((d) => (
                <button key={d.date} type="button" className={cellClass(d, day)}
                  tabIndex={d.date === focusedDate ? 0 : -1}
                  data-date={d.date}
                  aria-label={`${dmy(d.date)}: ${d.watches} lượt xem, ${d.added} đã thêm`}
                  onClick={() => setDay(day === d.date ? null : d.date)} />
              ))}
            </div>
          </div>
        </div>
        {day && (
          <div className="day-panel">
            <span className="label">{dmy(day)}</span>
            {entries.map((e) => (
              <button key={e.itemId + e.what} type="button" className="srow link" onClick={() => onOpen(e.itemId)}>
                <span className="t">{e.title}</span>
                <span className="n">{e.what === 'watch' ? 'đã xem' : 'đã thêm'}</span>
              </button>
            ))}
            {entries.length === 0 && <span className="stats-note">Không có gì ngày này.</span>}
          </div>
        )}
      </section>

      {stats.watches === 0 ? (
        <p className="stats-note">Chưa có lượt xem nào {sel === null ? '' : 'trong năm ' + sel}.</p>
      ) : (
        <>
          <div className="stats-pair">
            <section className="stats-sec">
              <span className="label">Tháng</span>
              {cols(stats.byMonth, MONTH_X, (i) => 'Tháng ' + (i + 1))}
            </section>
            <section className="stats-sec">
              <span className="label">Sao</span>
              {cols(stats.stars, STAR_X, (i) => (i + 1) / 2 + '★')}
            </section>
          </div>

          {(stats.topTags.length > 0 || stats.topPeople.length > 0) && (
            <div className="stats-pair lists">
              {stats.topTags.length > 0 && (
                <section className="stats-sec"><span className="label">Tag</span>{named(stats.topTags)}</section>
              )}
              {stats.topPeople.length > 0 && (
                <section className="stats-sec"><span className="label">Diễn viên</span>{named(stats.topPeople)}</section>
              )}
            </div>
          )}

          <section className="stats-sec">
            <span className="label">Mốc</span>
            {stats.first && link('Đầu tiên', stats.first)}
            {stats.last && stats.watches > 1 && link('Gần nhất', stats.last)}
          </section>
        </>
      )}
    </div>
  );
}
