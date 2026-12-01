'use client';
import { useState } from 'react';
import { setStatus, setPrivate, archive, addTag } from '@/lib/actions';
import './SelectionBar.css';

type Props = {
  ids: string[];
  onClear: () => void;
};

export default function SelectionBar({ ids, onClear }: Props) {
  const [tag, setTag] = useState('');

  if (ids.length === 0) return null;

  const handleStatus = async (status: string) => {
    await setStatus(ids, status as any);
    onClear();
  };

  const handleTagAdd = async () => {
    const t = tag.trim();
    if (t) {
      await addTag(ids, t);
      setTag('');
      onClear();
    }
  };

  const handleTagBlur = () => {
    if (!tag) setTag('');
  };

  const handlePrivate = async (value: boolean) => {
    await setPrivate(ids, value);
    onClear();
  };

  const handleArchive = async () => {
    await archive(ids);
    onClear();
  };

  return (
    <div className="sb-bar">
      <span className="sb-count">{ids.length}</span>
      <div className="sb-pills">
        <button type="button" className="sb-pill" onClick={() => void handleStatus('later')}>Sẽ xem</button>
        <button type="button" className="sb-pill" onClick={() => void handleStatus('watching')}>Đang xem</button>
        <button type="button" className="sb-pill" onClick={() => void handleStatus('done')}>Đã xem</button>
        <button type="button" className="sb-pill" onClick={() => setTag(tag)}>Tag</button>
        <button type="button" className="sb-pill" onClick={() => onClear()}>Đổi loại</button>
        <button type="button" className="sb-pill" onClick={() => void handlePrivate(true)}>🔒</button>
        <button type="button" className="sb-pill" onClick={() => void handleArchive()}>Lưu trữ</button>
      </div>
      {tag !== '' && (
        <div className="sb-tagrow">
          <input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); void handleTagAdd(); }
              if (e.key === 'Escape') setTag('');
            }}
            placeholder="Tên tag"
            autoFocus
          />
          <button type="button" className="sb-tag-save" onClick={() => void handleTagAdd()}>Lưu</button>
          <button type="button" className="sb-tag-cancel" onClick={() => setTag('')}>Huỷ</button>
        </div>
      )}
    </div>
  );
}