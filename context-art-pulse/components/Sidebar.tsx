'use client';
import { LockIcon, MoreIcon, PlusIcon, ReloadIcon, SearchIcon, UnlockIcon } from './Icons';
import Scope from './Scope';
import type { Counts } from '@/lib/views';
import type { SavedFilter } from '@/lib/types';
import type { ListWhich } from '@/lib/route';

export const LIST_NAME: Record<Exclude<ListWhich, { filter: string }>, string> = {
  later: 'Sẽ xem', watching: 'Đang xem', done: 'Đã xem', site: 'Site', person: 'Diễn viên', note: 'Note', review: 'Dọn', trash: 'Đã xoá', stats: 'Thống kê', folder: 'Thư mục',
};

const same = (a: ListWhich, b: ListWhich) => (typeof a === 'string' ? a === b : typeof b !== 'string' && a.filter === b.filter);

type Props = {
  counts: Counts; filters: SavedFilter[]; active: ListWhich; unlocked: boolean;
  onOpen: (w: ListWhich) => void; onAdd: () => void; onPalette: () => void; onCommands: () => void; onLock: () => void;
  reloading: boolean; onReload: () => void;
};

/** Desktop left column: counts per status and kind, saved filters, 🔒 at the bottom. */
export default function Sidebar({ counts, filters, active, unlocked, onOpen, onAdd, onPalette, onCommands, onLock, reloading, onReload }: Props) {
  const row = (w: ListWhich, name: string, n?: number) => (
    <button key={typeof w === 'string' ? w : 'f:' + w.filter} type="button" className="nav" aria-current={same(w, active) ? 'page' : undefined} onClick={() => onOpen(w)}>
      <span>{name}</span><span className="n">{n ?? ''}</span>
    </button>
  );
  return (
    <nav className="side">
      <div className="brandrow">
        <b className="brand">art-pulse</b>
        <button type="button" className="icon round plus" onClick={onAdd} aria-label="Thêm mục"><PlusIcon /></button>
      </div>
      <button type="button" className="side-search" onClick={onPalette}>
        <SearchIcon size={16} /><span>Tìm</span><kbd>⌘K</kbd>
      </button>
      {counts.review > 0 && row('review', LIST_NAME.review, counts.review)}
      {row('later', LIST_NAME.later, counts.later)}
      {row('watching', LIST_NAME.watching, counts.watching)}
      {row('done', LIST_NAME.done, counts.done)}
      <div className="gap" />
      {row('site', LIST_NAME.site, counts.site)}
      {counts.folder > 0 && row('folder', LIST_NAME.folder, counts.folder)}
      {row('person', LIST_NAME.person, counts.person)}
      {row('note', LIST_NAME.note, counts.note)}
      {filters.length > 0 && <div className="gap" />}
      {filters.map((f) => row({ filter: f.name }, f.name, counts.filters[f.name] ?? 0))}
      <div className="gap" />
      {row('stats', LIST_NAME.stats)}
      {row('trash', LIST_NAME.trash)}
      <div className="grow" />
      <div className="footer-card">
        {unlocked && <Scope variant="card" />}
        <div className="footer-row">
          <button type="button" className={'icon round lock' + (unlocked ? ' open' : '')} onClick={onLock} aria-label={unlocked ? 'Khoá' : 'Mở khoá'}>{unlocked ? <UnlockIcon size={18} /> : <LockIcon size={18} />}</button>
          <span className="footer-tools">
          <button type="button" className="icon round more" onClick={onCommands} aria-label="Lệnh" title="Lệnh (⌘⇧K)"><MoreIcon size={18} /></button>
          <button type="button" className={'icon round reload' + (reloading ? ' busy' : '')} onClick={onReload} disabled={reloading} aria-busy={reloading} aria-label="Tải lại"><ReloadIcon size={18} /></button>
          </span>
        </div>
      </div>
    </nav>
  );
}
