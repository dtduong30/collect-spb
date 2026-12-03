'use client';
import { LockIcon, PlusIcon, SearchIcon, UnlockIcon } from './Icons';
import Scope from './Scope';
import type { Counts } from '@/lib/views';
import { titleOf } from '@/lib/views';
import type { Item, SavedFilter } from '@/lib/types';
import type { ListWhich } from '@/lib/route';
import { localDay } from '@/lib/discover';
import { LIST_NAME } from './Sidebar';

type Props = {
  counts: Counts; filters: SavedFilter[]; recent: Item[]; unlocked: boolean;
  onOpen: (w: ListWhich) => void; onItem: (id: string) => void; onAdd: () => void; onPalette: () => void; onLock: () => void;
  reloading: boolean; onReload: () => void;
  memory: { onThisDay: { item: Item; year: number; what: 'watch' | 'add' }[]; stale: Item[] };
  onDice: () => void;
};

/** iPhone home: tiles with counts, then recently added rows. */
export default function Home({
  counts, filters, recent, unlocked,
  onOpen, onItem, onAdd, onPalette, onLock, reloading, onReload,
  memory, onDice
}: Props) {
  const tile = (w: ListWhich, name: string, n: number, big = false) => (
    <button key={typeof w === 'string' ? w : 'f:' + w.filter} type="button" className={'tile' + (big ? ' big' : '')} onClick={() => onOpen(w)}>
      <span className="num">{n}</span><span className="lbl">{name}</span>
    </button>
  );
  return (
    <section className="home">
      <header className="topbar">
        <b className="brand">art-pulse</b>
        <span className="tools">
          <button type="button" className={'icon round lock' + (unlocked ? ' open' : '')} onClick={onLock} aria-label={unlocked ? 'Khoá' : 'Mở khoá'}>{unlocked ? <UnlockIcon /> : <LockIcon />}</button>
          <button type="button" className="icon round" onClick={onPalette} aria-label="Tìm kiếm"><SearchIcon /></button>
          <button type="button" className="icon round plus" onClick={onAdd} aria-label="Thêm mục"><PlusIcon /></button>
        </span>
      </header>
      <div className="scoperow"><Scope /></div>
      {counts.review > 0 && (
        <button type="button" className="pill review" onClick={() => onOpen('review')}>{LIST_NAME.review} {counts.review}</button>
      )}
      <div className="tiles">
        {tile('later', LIST_NAME.later, counts.later, true)}
        {tile('watching', LIST_NAME.watching, counts.watching)}
        {tile('done', LIST_NAME.done, counts.done)}
        {tile('site', LIST_NAME.site, counts.site)}
        {tile('person', LIST_NAME.person, counts.person)}
        {tile('note', LIST_NAME.note, counts.note)}
        {filters.map((f) => tile({ filter: f.name }, f.name, counts.filters[f.name] ?? 0))}
      </div>
      {counts.later > 0 && (
        <button type="button" className="dice-card" onClick={onDice}>
          <span className="dice-ico" aria-hidden="true">🎲</span>
          <span className="dice-txt">
            <b>Tối nay xem gì?</b>
            <small>Bốc 1 trong {counts.later} mục Sẽ xem, ưu tiên mục nằm lâu</small>
          </span>
          <span className="dice-go" aria-hidden="true">›</span>
        </button>
      )}
      <div className="home-more">
        <button type="button" className="chip" onClick={() => onOpen('stats')}>{LIST_NAME.stats}</button>
        <button type="button" className="chip" onClick={() => onOpen('trash')}>{LIST_NAME.trash}</button>
        <button type="button" className="chip" onClick={onReload} disabled={reloading} aria-busy={reloading}>Tải lại</button>
      </div>
      {memory.onThisDay.length > 0 && (
        <section className="memory">
          <span className="label">NGÀY NÀY NĂM TRƯỚC</span>
          <div className="rows">
            {memory.onThisDay.map((m) => (
              <button key={`${m.item.id}-${m.year}-${m.what}`} type="button" className="row" onClick={() => onItem(m.item.id)}>
                <span className="t">{titleOf(m.item)}</span>
                <span className="n">{m.year} · {m.what === 'watch' ? 'đã xem' : 'đã thêm'}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {memory.stale.length > 0 && (
        <section className="memory">
          <span className="label">NẰM TRONG SẼ XEM HƠN 1 NĂM</span>
          <div className="rows">
            {memory.stale.map((it) => {
              const d = localDay(it.addedAt);
              return (
                <button key={it.id} type="button" className="row" onClick={() => onItem(it.id)}>
                  <span className="t">{titleOf(it)}</span>
                  <span className="n">từ {d.slice(5, 7)}/{d.slice(0, 4)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <div className="rows">
        {recent.map((it) => (
          <button key={it.id} type="button" className="row" onClick={() => onItem(it.id)}>
            <span className="t">{titleOf(it)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
