// Pure pointer → half-star math for components/Stars.tsx (kept apart so tests need no JSX).
/** 5 stars across `width`, each split in halves: left half of star 3 → 5, right half → 6, x ≤ 0 → 1, x ≥ width → 10. */
export function starsFromPointer(x: number, width: number): number {
  if (x <= 0) return 1;
  if (x >= width) return 10;
  const starW = width / 5;
  const idx = Math.min(4, Math.floor(x / starW));
  return (x - idx * starW) / starW < 0.5 ? idx * 2 + 1 : idx * 2 + 2;
}
