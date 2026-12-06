// App navigation state, mirrored to location.hash so back/forward work (spec §6.4).
export type ListWhich = 'later' | 'watching' | 'done' | 'site' | 'person' | 'note' | 'review' | 'trash' | 'stats' | 'folder' | { filter: string };
export type Route =
  | { view: 'home' }
  | { view: 'list'; which: ListWhich }
  | { view: 'item'; id: string; from: Route }
  | { view: 'person'; id: string; from: Route };

const LISTS = ['later', 'watching', 'done', 'site', 'person', 'note', 'review', 'trash', 'stats', 'folder'] as const;

const whichToHash = (w: ListWhich) => (typeof w === 'string' ? w : 'f/' + encodeURIComponent(w.filter));
function whichFromHash(s: string): ListWhich | null {
  if ((LISTS as readonly string[]).includes(s)) return s as ListWhich;
  if (s.startsWith('f/')) return { filter: decodeURIComponent(s.slice(2)) };
  return null;
}

/** `#/later`, `#/item/<id>@later`, `#/person/<id>@person`; home is `#/`. */
export function toHash(r: Route): string {
  switch (r.view) {
    case 'home': return '#/';
    case 'list': return '#/' + whichToHash(r.which);
    case 'item':
    case 'person': return `#/${r.view}/${encodeURIComponent(r.id)}@${toHash(r.from).slice(2)}`;
  }
}

export function fromHash(h: string): Route {
  const s = h.replace(/^#\/?/, '');
  if (!s) return { view: 'home' };
  const m = s.match(/^(item|person)\/([^@]+)@?(.*)$/);
  if (m) return { view: m[1] as 'item' | 'person', id: decodeURIComponent(m[2]), from: fromHash('#/' + m[3]) };
  const w = whichFromHash(s);
  return w ? { view: 'list', which: w } : { view: 'home' };
}

/** The list a route shows in the middle column on desktop (home → Sẽ xem). */
export function listOfRoute(r: Route): ListWhich {
  if (r.view === 'list') return r.which;
  if (r.view === 'item' || r.view === 'person') return listOfRoute(r.from);
  return 'later';
}
