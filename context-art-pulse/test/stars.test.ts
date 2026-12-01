import { describe, it, expect } from 'vitest';
import { starsFromPointer } from '../components/Stars';

describe('starsFromPointer', () => {
  it('left half of star 3 → 5', () => {
    // 5 stars over width 100: star 3 spans [40, 60); its left half → 5
    expect(starsFromPointer(45, 100)).toBe(5);
  });
  it('right half of star 3 → 6', () => {
    expect(starsFromPointer(55, 100)).toBe(6);
    expect(starsFromPointer(5, 100)).toBe(1);
    expect(starsFromPointer(95, 100)).toBe(10);
  });
  it('x <= 0 → 1', () => {
    expect(starsFromPointer(0, 10)).toBe(1);
    expect(starsFromPointer(-5, 10)).toBe(1);
  });
  it('x >= width → 10', () => {
    expect(starsFromPointer(10, 10)).toBe(10);
    expect(starsFromPointer(50, 10)).toBe(10);
  });
});
