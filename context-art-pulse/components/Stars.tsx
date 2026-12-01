'use client';
import { createElement, useCallback, useEffect, useId, useRef, useState } from 'react';
import './Stars.css';

/** 5 stars across `width`, each split in halves: left half of star 3 → 5, right half → 6, x ≤ 0 → 1, x ≥ width → 10. */
export function starsFromPointer(x: number, width: number): number {
  if (x <= 0) return 1;
  if (x >= width) return 10;
  const starW = width / 5;
  const idx = Math.min(4, Math.floor(x / starW));
  return (x - idx * starW) / starW < 0.5 ? idx * 2 + 1 : idx * 2 + 2;
}

const STAR_PATH = 'M12 2.6l2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.4l-5.81 3.06 1.11-6.47L2.6 9.45l6.5-.95L12 2.6z';

type Props = { value: number | null; onChange?: (v: number | null) => void; className?: string };

/** Half-star rating: thick outlined inline SVG stars, half fill via clip, spring pop on the star just set. */
export default function Stars({ value, onChange, className }: Props) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [pop, setPop] = useState<number | null>(null);
  const popTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const readOnly = !onChange;
  const uid = useId().replace(/:/g, '');

  useEffect(() => () => clearTimeout(popTimer.current), []);

  const fire = useCallback(
    (v: number | null) => {
      if (!onChange) return;
      const next = v === value ? null : v; // tapping the current value clears it
      onChange(next);
      if (next != null) {
        setPop(next);
        clearTimeout(popTimer.current);
        popTimer.current = setTimeout(() => setPop(null), 250);
      }
    },
    [onChange, value],
  );

  const onPointer = (e: React.PointerEvent) => {
    if (readOnly) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    fire(starsFromPointer(e.clientX - rect.left, rect.width));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (readOnly) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      fire(Math.min(10, (value ?? 0) + 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      fire(Math.max(1, (value ?? 1) - 1));
    } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
      e.preventDefault();
      onChange(null);
    }
  };

  const filled = value ?? 0;
  const kids = [1, 2, 3, 4, 5].map((n) => {
    const state = filled >= n * 2 ? 'full' : filled === n * 2 - 1 ? 'half' : 'empty';
    const isPop = pop != null && Math.ceil(pop / 2) === n;
    return (
      <svg key={n} viewBox="0 0 24 24" className={'st ' + state + (isPop ? ' pop' : '')} aria-hidden>
        {state === 'full' && <path className="st-fill" d={STAR_PATH} />}
        {state === 'half' && <path className="st-fill" d={STAR_PATH} clipPath={`url(#${uid}-h)`} />}
        <path className="st-outline" d={STAR_PATH} />
      </svg>
    );
  });
  kids.unshift(<svg key="defs" width="0" height="0" style={{ position: 'absolute' }} aria-hidden><clipPath id={uid + '-h'}><rect x="0" y="0" width="12" height="24" /></clipPath></svg>);
  return createElement('div', {
    ref: trackRef,
    className: 'stars' + (readOnly ? ' ro' : '') + (className ? ' ' + className : ''),
    role: readOnly ? 'img' : 'slider',
    'aria-label': '★',
    'aria-valuemin': 1,
    'aria-valuemax': 10,
    'aria-valuenow': value ?? 0,
    tabIndex: readOnly ? undefined : 0,
    onPointerDown: readOnly ? undefined : onPointer,
    onKeyDown: readOnly ? undefined : onKeyDown,
    children: kids,
  });
}