import { useState } from 'react';
import { tagFacets } from '@/lib/selectors';
import type { Item, Tag } from '@/lib/types';
import { ICON, KIND_NAME } from './ItemList';

export type F = { status: string[]; kind: string[]; tags: string[] };
export const NO_FILTER: F = { status: [], kind: [], tags: [] };
const STATUSES = ['Sẽ xem', 'Đang xem', 'Đã xem'];
const KINDS = ['video', 'film', 'code'] as const;
const GROUPS = ['gu', 'body', 'vùng', 'thể loại', 'khác'];

/** `base` = the list after status/kind filters, so tag counts match what a tap would show. */
export default function Filters({ base, tags, f, setF }: { base: Item[]; tags: Tag[]; f: F; setF: (f: F) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const chip = (k: keyof F, v: string, label: string, n?: number) => {
    const on = f[k].includes(v);
    return (
      <button key={v} type="button" className="chip" aria-pressed={on}
        onClick={() => setF({ ...f, [k]: on ? f[k].filter((x) => x !== v) : [...f[k], v] })}>
        {label}{n != null && <span className="dim">{n}</span>}
      </button>
    );
  };
  const tagName = (v: string) => tags.find((t) => t.id === v && !t.deletedAt && !t.mergedInto)?.name;
  const label = (k: keyof F, v: string) => (k === 'kind' ? `${ICON[v as keyof typeof ICON]} ${KIND_NAME[v as keyof typeof KIND_NAME]}` : k === 'tags' ? tagName(v)! : v);
  // a tag that is no longer live (deleted/merged) gets no chip rather than a raw id
  const active = (['status', 'kind', 'tags'] as const).flatMap((k) => f[k].filter((v) => k !== 'tags' || tagName(v)).map((v) => ({ k, v })));
  return (
    <>
      <div className="chips">
        <button type="button" className="chip" aria-expanded={show} onClick={() => setShow(!show)}>Lọc{active.length > 0 && ` · ${active.length}`}</button>
        {!show && active.map(({ k, v }) => (
          <button key={k + v} type="button" className="chip" aria-label={`Bỏ lọc ${label(k, v)}`}
            onClick={() => setF({ ...f, [k]: f[k].filter((x) => x !== v) })}>{label(k, v)} ×</button>
        ))}
      </div>
      {show && <>
      <div className="chips"><span className="glabel">trạng thái</span>{STATUSES.map((s) => chip('status', s, s))}</div>
      <div className="chips"><span className="glabel">loại</span>{KINDS.map((k) => chip('kind', k, `${ICON[k]} ${KIND_NAME[k]}`))}</div>
      {GROUPS.map((g) => {
        const fc = tagFacets(base, tags, g, open === g ? Infinity : 5);
        if (!fc.top.length) return null;
        return (
          <div className="chips" key={g}>
            <span className="glabel">{g}</span>
            {fc.top.map(({ tag, n }) => chip('tags', tag.id, tag.name, n))}
            {fc.more > 0 && <button type="button" className="chip" onClick={() => setOpen(g)}>+{fc.more}</button>}
          </div>
        );
      })}
      {f.status.length + f.kind.length + f.tags.length > 0 && (
        <div className="chips"><button type="button" className="chip" onClick={() => setF(NO_FILTER)}>✕ Xoá lọc</button></div>
      )}
      </>}
    </>
  );
}
