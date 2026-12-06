'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Item, Format, TagGroup } from '@/lib/types';
import type { Store } from '@/lib/views';
import { fold } from '@/lib/fold';
import { GROUPS, GROUP_NAME, groupOf } from '@/lib/tagGroup';
import { setTagGroup } from '@/lib/actions';

const FORMATS: (Format | 'all')[] = ['all', 'film', 'series', 'clip', 'playlist', 'folder'];
const FORMAT_NAME: Record<Format | 'all', string> = { all: 'Tất cả', film: 'Phim lẻ', series: 'Phim bộ', clip: 'Clip', playlist: 'Playlist', folder: 'Thư mục' };
const TOP = 6;

type Opts = { formats: boolean };

/** The one ≡ filter shared by every tagged list: format chips (optional) and tag chips grouped
 *  Thể loại / Quốc gia / Cảm giác / Khác, with "+N" and long-press (touch) or right-click (desktop)
 *  to move a tag to another group. Returns the button + panel to place, and `keep(it)` for filtering. */
export function useListFilter(base: Item[], store: Store, opts: Opts): { button: ReactNode; panel: ReactNode; keep(it: Item): boolean; active: number; tags: string[] } {
  const [selFormat, setSelFormat] = useState<Format | null>(null);
  const [selTags, setSelTags] = useState<string[]>([]);
  const [opened, setOpened] = useState<Set<TagGroup>>(new Set());
  const [regroup, setRegroup] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);

  // tags of this list, most used first (ties alphabetical)
  const allTags = useMemo(() => {
    const n = new Map<string, number>();
    for (const it of base) for (const t of it.tags) n.set(t, (n.get(t) ?? 0) + 1);
    const name = (t: string) => store.tags.get(t)?.name ?? t;
    return [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || fold(name(a)).localeCompare(fold(name(b))));
  }, [base, store]);

  // one row per group; each row shows its most used tags (picked ones first) until "+N" opens it
  const byGroup = useMemo(() => GROUPS.map((g) => {
    const all = allTags.filter((t) => { const tag = store.tags.get(t); return tag ? groupOf(tag) === g : g === 'other'; });
    const ordered = [...all.filter((t) => selTags.includes(t)), ...all.filter((t) => !selTags.includes(t))];
    return { g, all, shown: opened.has(g) ? ordered : ordered.slice(0, Math.max(TOP, selTags.filter((t) => all.includes(t)).length)) };
  }).filter((r) => r.all.length > 0), [allTags, selTags, opened, store]);

  // long-press (touch) or right-click (desktop) on a tag opens the group picker for it
  const hold = useRef<{ t?: ReturnType<typeof setTimeout>; fired?: boolean }>({});
  const holdStart = (id: string) => { hold.current.fired = false; hold.current.t = setTimeout(() => { hold.current.fired = true; setRegroup(id); }, 450); };
  const holdEnd = () => clearTimeout(hold.current.t);
  const toggleTag = (t: string) => setSelTags((cur) => cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]);

  // Close regroup on Esc key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setRegroup(null); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  // Close regroup on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (regroup && target && !target.closest('.lst-regroup')) setRegroup(null);
    };
    addEventListener('click', onClick);
    return () => removeEventListener('click', onClick);
  }, [regroup]);

  const keep = useCallback((it: Item) => {
    if (selFormat && it.format !== selFormat) return false;
    if (selTags.length && !selTags.every((t) => it.tags.includes(t))) return false;
    return true;
  }, [selFormat, selTags]);

  const active = (selFormat ? 1 : 0) + selTags.length;
  const hasFormats = opts.formats;
  const showButton = hasFormats || allTags.length > 0;

  const button = showButton ? (
    <button type="button" className={'icon lst-filter' + (active ? ' on' : '')} aria-expanded={filterOpen}
      aria-label="Lọc" onClick={() => setFilterOpen((v) => !v)}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M3 5h14M6 10h8M8.5 15h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      {active > 0 && !filterOpen && <span className="lst-count">{active}</span>}
    </button>
  ) : null;

  const panel = filterOpen ? (
    <div className="lst-chips">
      {hasFormats && (
        <div className="lst-chiprow">
          {FORMATS.filter((f) => f !== 'all').map((f) => (
            <button key={f} type="button" className={'chip' + (selFormat === f ? ' on' : '')} aria-pressed={selFormat === f}
              onClick={() => setSelFormat(selFormat === f ? null : (f as Format))}>{FORMAT_NAME[f]}</button>
          ))}
        </div>
      )}
      {byGroup.map(({ g, all, shown }) => (
        <div key={g} className="lst-group">
          <span className="label lst-glabel">{GROUP_NAME[g]}</span>
          <div className="lst-chiprow">
            {shown.map((t) => (
              <button key={t} type="button" className={'chip' + (selTags.includes(t) ? ' on' : '') + (regroup === t ? ' hold' : '')}
                aria-pressed={selTags.includes(t)}
                onPointerDown={() => holdStart(t)} onPointerUp={holdEnd} onPointerLeave={holdEnd} onPointerCancel={holdEnd}
                onContextMenu={(e) => { e.preventDefault(); setRegroup(t); }}
                onClick={() => { if (hold.current.fired) { hold.current.fired = false; return; } toggleTag(t); }}>
                {store.tags.get(t)?.name ?? t}
              </button>
            ))}
            {all.length > shown.length && (
              <button type="button" className="chip more" onClick={() => setOpened((o) => new Set(o).add(g))}>+{all.length - shown.length}</button>
            )}
          </div>
          {regroup && all.includes(regroup) && (
            <div className="lst-regroup">
              {GROUPS.map((to) => (
                <button key={to} type="button" className={'chip' + (to === g ? ' on' : '')}
                  onClick={() => { void setTagGroup(regroup, to); setRegroup(null); }}>{GROUP_NAME[to]}</button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  ) : null;

  return { button, panel, keep, active, tags: selTags };
}