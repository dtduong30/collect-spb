'use client';
import { useId, type ReactNode } from 'react';

/** Generic popover menu: a ⋯ button + an auto-positioned popover. No ARIA menu roles (it holds inputs, not just actions). */
type MenuProps = { label: string; children: ReactNode };
export default function Menu({ label, children }: MenuProps) {
  const id = useId();
  return (
    <>
      <button type="button" className="more" aria-label={label} popoverTarget={id}>⋯</button>
      <div id={id} popover="auto" className="menu-pop">{children}</div>
    </>
  );
}

/** Button inside a popover: runs onSelect then closes the popover. */
type MenuItemProps = { onSelect: () => void; danger?: boolean; children: ReactNode };
export function MenuItem({ onSelect, danger, children }: MenuItemProps) {
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    onSelect();
    (e.currentTarget.closest('[popover]') as HTMLElement | null)?.hidePopover();
  };
  return (
    <button type="button" className={danger ? 'mi danger' : 'mi'} onClick={handleClick}>
      {children}
    </button>
  );
}