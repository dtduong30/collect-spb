'use client';
import { useMemo } from 'react';
import type { Store } from '@/lib/views';
import { titleOf } from '@/lib/views';
import { trashList, undelete, purge } from '@/lib/trash';
import { restore } from '@/lib/actions';
import { useMode } from '@/lib/mode';
import './Trash.css';

const DDMM = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return day + '/' + m;
};

const purgeOne = (id: string) => {
  if (confirm('Xoá vĩnh viễn mục này? Không khôi phục được.')) void purge([id]);
};

export default function Trash({ store }: { store: Store }) {
  const mode = useMode();
  const { deleted, archived } = useMemo(
    () => trashList(store, mode.unlocked),
    [store, mode]
  );

  return (
    <div className="trash">
      {deleted.length > 0 && (
        <div className="trash-group">
          <div className="trash-head">
            <span className="label">ĐÃ XOÁ</span>
            <button type="button" className="chip danger" onClick={() => {
              if (confirm(`Xoá vĩnh viễn ${deleted.length} mục? Không khôi phục được.`)) void purge(deleted.map((it) => it.id));
            }}>Xoá hết</button>
          </div>
          <div className="rows">
            {deleted.map((it) => (
              <div key={it.id} className="row" aria-label={titleOf(it)}>
                <span className="t">{titleOf(it)}</span>
                <span className="trash-date">{DDMM(it.deletedAt)}</span>
                <button type="button" className="chip" onClick={(e) => { e.stopPropagation(); void undelete([it.id]); }}>Khôi phục</button>
                <button type="button" className="chip danger" onClick={(e) => { e.stopPropagation(); purgeOne(it.id); }}>Xoá hẳn</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {archived.length > 0 && (
        <div className="trash-group">
          <span className="label">LƯU TRỮ</span>
          <div className="rows">
            {archived.map((it) => (
              <div key={it.id} className="row" aria-label={titleOf(it)}>
                <span className="t">{titleOf(it)}</span>
                <span className="trash-date">{DDMM(it.updatedAt)}</span>
                <button type="button" className="chip" onClick={(e) => { e.stopPropagation(); void restore([it.id]); }}>Khôi phục</button>
                <button type="button" className="chip danger" onClick={(e) => { e.stopPropagation(); purgeOne(it.id); }}>Xoá hẳn</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {deleted.length === 0 && archived.length === 0 && (
        <div className="empty-state"><p>Thùng rác trống.</p></div>
      )}
    </div>
  );
}
