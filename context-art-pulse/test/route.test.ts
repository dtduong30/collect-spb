import { describe, expect, it } from 'vitest';
import { fromHash, listOfRoute, toHash, type Route } from '../lib/route';

describe('route', () => {
  const cases: Route[] = [
    { view: 'home' },
    { view: 'list', which: 'later' },
    { view: 'list', which: { filter: 'Phim bộ Hàn' } },
    { view: 'item', id: 'i_01/x', from: { view: 'list', which: 'done' } },
    { view: 'person', id: 'p_alyxstar', from: { view: 'home' } },
    { view: 'item', id: 'a', from: { view: 'person', id: 'p_b', from: { view: 'list', which: 'person' } } },
  ];
  it('round-trips through the hash', () => {
    for (const r of cases) expect(fromHash(toHash(r))).toEqual(r);
  });
  it('unknown hashes fall back to home', () => {
    expect(fromHash('#/nope')).toEqual({ view: 'home' });
    expect(fromHash('')).toEqual({ view: 'home' });
  });
  it('desktop middle column follows the route back to its list', () => {
    expect(listOfRoute({ view: 'home' })).toBe('later');
    expect(listOfRoute(cases[3])).toBe('done');
    expect(listOfRoute(cases[5])).toBe('person');
  });
});
