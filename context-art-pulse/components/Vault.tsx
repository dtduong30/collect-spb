import { useMemo } from 'react';
import { vaultItems } from '@/lib/selectors';
import type { Item } from '@/lib/types';
import type { Ctx } from './App';
import ItemList from './ItemList';

type Props = { items: Item[]; ctx: Ctx; selId: string | null; onSelect: (id: string) => void; onClose: () => void };

/** 🔒 Két: secret items only. Rendered only while mode.vaultOpen, which locking clears. */
export default function Vault({ items, ctx, selId, onSelect, onClose }: Props) {
  const list = useMemo(() => vaultItems(items), [items]);
  return (
    <div className="fade">
      <button type="button" className="back" onClick={onClose}>← Nguồn</button>
      {list.length > 0 ? (
        <>
          <h3 className="sec">Két</h3>
          <ItemList items={list} ctx={ctx} selId={selId} onSelect={onSelect} />
        </>
      ) : (
        <div className="empty">Trống</div>
      )}
    </div>
  );
}
