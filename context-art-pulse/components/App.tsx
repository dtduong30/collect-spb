'use client';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { checkIdle, getSnapshot, lock, subscribe, touch, visible } from '@/lib/mode';
import { counts, filmHosts, recent } from '@/lib/views';
import { addPerson, addTag, saveFilter, setKind, setPrivate } from '@/lib/actions';
import { commandList, exportJson, postLinkChecks } from '@/lib/commands';
import type { FilterQuery } from '@/lib/types';
import { startSyncTriggers } from '@/lib/sync-client';
import { fromHash, listOfRoute, toHash, type ListWhich, type Route } from '@/lib/route';
import { useStore } from './useStore';
import Sidebar, { LIST_NAME } from './Sidebar';
import Home from './Home';
import Lock from './Lock';
import RegisterSW from './RegisterSW';
import List from './List';
import Diary from './Diary';
import Sites from './Sites';
import People from './People';
import Detail from './Detail';
import PersonPage from './PersonPage';
import Review from './Review';
import Add from './Add';
import Palette from './Palette';
import SelectionBar from './SelectionBar';

const listName = (w: ListWhich) => (typeof w === 'string' ? LIST_NAME[w] : w.filter);

/**
 * Shell (spec §6.4). Desktop ≥ 900 px: sidebar | list | detail. iPhone: one view at a time (home → list → detail),
 * chosen by `data-view` in CSS. The route lives in location.hash so back/forward work.
 */
export default function App() {
  const store = useStore();
  const mode = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [route, setRoute] = useState<Route>(() => fromHash(location.hash));
  const [pin, setPin] = useState<null | 'enter' | 'change'>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    const onHash = () => setRoute(fromHash(location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if (e.key === 'Escape' && picked.size) setPicked(new Set());
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [picked]);
  useEffect(() => { setPicked(new Set()); }, [route.view === 'list' || route.view === 'home' ? toHash(route) : '']);
  useEffect(() => startSyncTriggers(), []);
  useEffect(() => {
    const onAct = () => touch();
    const onWake = () => { if (document.visibilityState === 'visible') checkIdle(); };
    addEventListener('pointerdown', onAct);
    addEventListener('keydown', onAct);
    addEventListener('focus', checkIdle);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      removeEventListener('pointerdown', onAct); removeEventListener('keydown', onAct);
      removeEventListener('focus', checkIdle); document.removeEventListener('visibilitychange', onWake);
    };
  }, []);

  const go = (r: Route) => { location.hash = toHash(r); };
  const openList = (w: ListWhich) => go({ view: 'list', which: w });
  const openItem = (id: string) => go({ view: 'item', id, from: route.view === 'item' || route.view === 'person' ? route.from : route });
  const onLock = () => (mode.unlocked ? lock() : setPin('enter'));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  const view = useMemo(() => {
    if (!store) return null;
    const filters = store.filters.filter((f) => mode.unlocked || !f.private);
    return { filters, counts: counts(store, visible), recent: recent(store, visible, 8) };
  }, [store, mode]);
  if (!store || !view) return <RegisterSW />;

  const which = listOfRoute(route);
  const selectedId = route.view === 'item' || route.view === 'person' ? route.id : undefined;
  const openPerson = (id: string) => go({ view: 'person', id, from: route.view === 'item' || route.view === 'person' ? route.from : route });
  const dataView = route.view === 'home' ? 'home' : route.view === 'list' ? 'list' : 'detail';
  const targets = picked.size ? [...picked] : selectedId && route.view === 'item' ? [selectedId] : [];
  const nextKind = { watch: 'site', site: 'note', note: 'watch' } as const;
  // ponytail: tag name and filter name use the native prompt (empty message); a custom inline field if it feels wrong
  const commands = commandList({
    open: go, addOpen: () => setAddOpen(true), lock,
    checkLinks: (ids) => postLinkChecks(ids, () => {}),
    pin: () => setPin(mode.unlocked ? 'change' : 'enter'),
    exportData: async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportJson(store)], { type: 'application/json' }));
      a.download = `art-pulse-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); URL.revokeObjectURL(a.href);
    },
    logout: () => { const f = document.createElement('form'); f.method = 'post'; f.action = '/api/logout'; document.body.append(f); f.submit(); },
    saveFilter: () => {
      const name = prompt('')?.trim();
      if (!name) return;
      const q: FilterQuery = typeof which !== 'string' ? store.filters.find((f) => f.name === which.filter)?.query ?? {}
        : which === 'later' || which === 'watching' || which === 'done' ? { kind: 'watch', status: which }
        : which === 'site' || which === 'note' ? { kind: which } : {};
      void saveFilter(name, q, mode.unlocked);
    },
    tag: (ids) => { const name = prompt('')?.trim(); if (name) void addTag(ids, name); },
    kind: (ids) => { const it = store.items.find((i) => i.id === ids[0]); if (it) void setKind(ids, nextKind[it.kind]); },
    togglePrivate: (ids) => setPrivate(ids, !ids.every((id) => store.items.find((i) => i.id === id)?.private)),
  });
  const middle = which === 'done' ? <Diary store={store} selectedId={selectedId} onOpen={openItem} />
    : which === 'site' ? <Sites store={store} selectedId={selectedId} onOpen={openItem} />
    : which === 'person' ? <People store={store} selectedId={selectedId} onOpen={openPerson} />
    : which === 'review' ? <Review store={store} onDone={() => openList('later')} onAddPerson={addPerson} />
    : <List key={typeof which === 'string' ? which : 'f:' + which.filter} store={store} which={which} selectedId={selectedId} onOpen={openItem}
        selected={picked} onToggle={toggle} />;

  return (
    <div className={'app' + (which === 'review' ? ' wide' : '')} data-view={dataView}>
      <RegisterSW />
      <Sidebar counts={view.counts} filters={view.filters} active={which} unlocked={mode.unlocked}
        onOpen={openList} onAdd={() => setAddOpen(true)} onPalette={() => setPaletteOpen(true)} onLock={onLock} />
      <Home counts={view.counts} filters={view.filters} recent={view.recent} unlocked={mode.unlocked}
        onOpen={openList} onItem={openItem} onAdd={() => setAddOpen(true)} onPalette={() => setPaletteOpen(true)} onLock={onLock} />
      <section className="list" key={'l' + toHash({ view: 'list', which })}>
        <header className="bar">
          <button type="button" className="icon back" onClick={() => history.back()} aria-label="←">←</button>
          <h2 className="label">{listName(which)}</h2>
        </header>
        {middle}
      </section>
      <section className="detail" key={'d' + (selectedId ?? '')}>
        <header className="bar">
          <button type="button" className="icon back" onClick={() => history.back()} aria-label="←">←</button>
        </header>
        {route.view === 'item' && <Detail store={store} id={route.id} onPerson={openPerson} onDeleted={() => history.back()} />}
        {route.view === 'person' && <PersonPage store={store} id={route.id} onOpen={openItem} />}
      </section>
      {pin && <Lock change={pin === 'change'} onClose={() => setPin(null)} />}
      <Add open={addOpen} onClose={() => setAddOpen(false)} isPrivate={mode.unlocked} filmHosts={filmHosts(store)}
        onSaved={(id, existed) => { if (existed) openItem(id); }} />
      <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} store={store} selection={targets}
        openItem={openItem} openPerson={openPerson} commands={commands} />
      {picked.size > 0 && <SelectionBar ids={[...picked]} onClear={() => setPicked(new Set())} />}
    </div>
  );
}
