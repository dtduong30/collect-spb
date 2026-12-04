'use client';
import { useEffect, useRef, useState } from 'react';
import { BackIcon, PlusIcon, SearchIcon } from './Icons';
import './ListBar.css';

type Props = { title: string; onBack(): void; onSearch(): void; onAdd(): void; selecting?: boolean; onSelect?(): void };

/**
 * List header. Desktop: the small sticky label as before. Phone: iOS large title; once it scrolls under the sticky row,
 * the row shows the title small. The row always holds ‹ Home, Chọn (lists that support it), 🔍 and +.
 */
export default function ListBar({ title, onBack, onSearch, onAdd, selecting, onSelect }: Props) {
  const big = useRef<HTMLHeadingElement>(null);
  const [mini, setMini] = useState(false);
  useEffect(() => {
    const el = big.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const bar = el.parentElement?.querySelector('header.lb') as HTMLElement;
    const rootMargin = `-${(bar?.offsetHeight ?? 56)}px 0px 0px 0px`;
    const io = new IntersectionObserver(([e]) => setMini(!e.isIntersecting), { root: el.closest('section'), rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <header className={'bar lb' + (mini ? ' mini' : '')}>
        <button type="button" className="nav-back" onClick={onBack}><BackIcon size={22} />Home</button>
        <h2 className="label lb-title">{title}</h2>
        <span className="lb-tools">
          {onSelect && <button type="button" className="lb-sel" aria-pressed={!!selecting} onClick={onSelect}>{selecting ? 'Xong' : 'Chọn'}</button>}
          <button type="button" className="icon hb" onClick={onSearch} aria-label="Tìm kiếm"><SearchIcon size={22} /></button>
          <button type="button" className="icon hb accent" onClick={onAdd} aria-label="Thêm mục"><PlusIcon size={22} /></button>
        </span>
      </header>
      <p ref={big} className="lb-big" aria-hidden="true">{title}</p>
    </>
  );
}
