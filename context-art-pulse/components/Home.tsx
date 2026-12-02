'use client';
import { LockIcon, PlusIcon, SearchIcon, UnlockIcon } from './Icons';
import Scope from './Scope';
import type { Counts } from '@/lib/views';
import { titleOf } from '@/lib/views';
import type { Item, SavedFilter } from '@/lib/types';
import type { ListWhich } from '@/lib/route';
import { LIST_NAME } from './Sidebar';

type Props = {
  counts: Counts; filters: SavedFilter[]; recent: Item[]; unlocked: boolean;
  onOpen: (w: ListWhich) => void; onItem: (id: string) => void; onAdd: () => void; onPalette: () => void; onLock: () => void;
  reloading: boolean; onReload: () => void;
};

/** iPhone home: tiles with counts, then recently added rows. */
export default function Home({ counts, filters, recent, unlocked, onOpen, onItem, onAdd, onPalette, onLock, reloading, onReload }: Props) {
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
          <button type="button" className={'icon round lock' + (unlocked ? ' open' : '')} onClick={onLock} aria-label="🔒">{unlocked ? <UnlockIcon /> : <LockIcon />}</button>
          <button type="button" className="icon round" onClick={onPalette} aria-label="⌘K"><SearchIcon /></button>
          <button type="button" className="icon round plus" onClick={onAdd} aria-label="+"><PlusIcon /></button>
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
      <div className="home-more">
        <button type="button" className="chip" onClick={() => onOpen('stats')}>{LIST_NAME.stats}</button>
        <button type="button" className="chip" onClick={() => onOpen('trash')}>{LIST_NAME.trash}</button>
        <button type="button" className="chip" onClick={onReload} disabled={reloading} aria-busy={reloading}>Tải lại</button>
      </div>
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
