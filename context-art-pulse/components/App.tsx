'use client';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { checkIdle, getSnapshot, lock, subscribe, touch, visible } from '@/lib/mode';
import { counts, filmHosts, recent, peopleList } from '@/lib/views';
import { addPerson, addTag, saveFilter, setKind, setPrivate } from '@/lib/actions';
import { commandList, exportJson, postLinkChecks } from '@/lib/commands';
import { diaryCsv, localDay } from '@/lib/stats';
import { onThisDay, staleLater, weightedPick } from '@/lib/discover';
import type { FilterQuery } from '@/lib/types';
import { pendingChanges, resetAndPull, startSyncTriggers } from '@/lib/sync-client';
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
import TagInput from './TagInput';
import UndoToast from './UndoToast';
import Trash from './Trash';
import Stats from './Stats';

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
  const [reloading, setReloading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [tagFor, setTagFor] = useState<string[] | null>(null);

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
  // iPhone: swipe right from the left edge goes back (no back buttons). The page follows the finger.
  useEffect(() => {
    const app = () => document.querySelector<HTMLElement>('.app');
    let x0 = 0, y0 = 0, on = false;
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      on = innerWidth < 900 && t.clientX < 28 && location.hash.length > 2 && !document.querySelector('dialog[open]');
      x0 = t.clientX; y0 = t.clientY;
    };
    const move = (e: TouchEvent) => {
      if (!on) return;
      const t = e.touches[0], dx = t.clientX - x0;
      if (Math.abs(t.clientY - y0) > 40 && dx < 30) { on = false; app()?.style.removeProperty('--swipe'); return; } // a vertical scroll
      app()?.style.setProperty('--swipe', Math.max(0, dx) + 'px');
    };
    const end = (e: TouchEvent) => {
      if (!on) return;
      on = false;
      const dx = e.changedTouches[0].clientX - x0;
      app()?.style.removeProperty('--swipe');
      if (dx > 80) history.back();
    };
    addEventListener('touchstart', start, { passive: true });
    addEventListener('touchmove', move, { passive: true });
    addEventListener('touchend', end);
    addEventListener('touchcancel', end);
    return () => {
      removeEventListener('touchstart', start); removeEventListener('touchmove', move);
      removeEventListener('touchend', end); removeEventListener('touchcancel', end);
    };
  }, []);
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

  // Clear multi-select when lock state changes
  useEffect(() => {
    setPicked(new Set());
  }, [mode.unlocked, mode.scope]);

  const go = (r: Route) => { location.hash = toHash(r); };
  const openList = (w: ListWhich) => go({ view: 'list', which: w });
  const openItem = (id: string) => go({ view: 'item', id, from: route.view === 'item' || route.view === 'person' ? route.from : route });
  const onLock = () => (mode.unlocked ? lock() : setPin('enter'));
  const onReload = async () => {
    const n = await pendingChanges();
    if (n > 0 && !confirm('Bỏ ' + n + ' thay đổi chưa gửi?')) return;
    setReloading(true);
    try { await resetAndPull(); } catch { /* offline: the next sync retries from cursor 0 */ }
    setReloading(false);
  };
  // 🎲 Tối nay xem gì: weighted pick over the visible Sẽ xem items
  const onDice = () => {
    const pick = store && weightedPick(store.items.filter((it) => it.kind === 'watch' && it.status === 'later' && !it.archived && visible(it)));
    if (pick) openItem(pick.id);
  };
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  const view = useMemo(() => {
    if (!store) return null;
    const filters = store.filters.filter((f) => mode.unlocked || !f.private);
    const today = localDay(new Date().toISOString());
    const memory = { onThisDay: onThisDay(store, visible, today), stale: staleLater(store, visible, today) };
    return { filters, counts: counts(store, visible), recent: recent(store, visible, 8), memory };
  }, [store, mode]);
  const which = listOfRoute(route);
  const selectedId = route.view === 'item' || route.view === 'person' ? route.id : undefined;
  // Hide private things after lock: do not render Detail/PersonPage when not visible
  const item = store && selectedId ? store.items.find((i) => i.id === selectedId) : undefined;
  const itemHidden = !!store && route.view === 'item' && (!item || !visible(item));
  const personHidden = !!store && route.view === 'person' && !!selectedId
    && !peopleList(store, visible).some((p) => p.person.id === selectedId);
  // Navigate back on mobile when routed item/person becomes hidden
  useEffect(() => {
    if ((itemHidden || personHidden) && innerWidth < 900) {
      const r = route as any;
      if (r.from) go(r.from);
    }
  }, [itemHidden, personHidden]);
  const openPerson = (id: string) => go({ view: 'person', id, from: route.view === 'item' || route.view === 'person' ? route.from : route });
  const dataView = route.view === 'home' ? 'home' : route.view === 'list' ? 'list' : 'detail';
  const targets = useMemo(
    () => (picked.size ? [...picked] : selectedId && route.view === 'item' ? [selectedId] : []),
    [picked, selectedId, route.view],
  );
  // ponytail: the saved-filter name still uses the native prompt; TagInput-style field if it feels wrong
  const commands = useMemo(() => !store ? [] : commandList({
    open: go, addOpen: () => setAddOpen(true), lock, reload: () => { void onReload(); },
    checkLinks: (ids) => postLinkChecks(ids, () => {}),
    pin: () => setPin(mode.unlocked ? 'change' : 'enter'),
    exportData: async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportJson(store)], { type: 'application/json' }));
      a.download = `art-pulse-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); URL.revokeObjectURL(a.href);
    },
    exportCsv: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + diaryCsv(store, visible)], { type: 'text/csv;charset=utf-8' }));
      a.download = `art-pulse-diary-${new Date().toISOString().slice(0, 10)}.csv`;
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
    tag: (ids) => setTagFor(ids),
    kind: (ids, k) => void setKind(ids, k),
    togglePrivate: (ids) => setPrivate(ids, !ids.every((id) => store.items.find((i) => i.id === id)?.private)),
  }), [store, mode, which, route]);
  // every hook above runs on every render; render nothing until the local store has loaded
  if (!store || !view) return <RegisterSW />;
  const middle = which === 'done' ? <Diary store={store} selectedId={selectedId} onOpen={openItem} />
    : which === 'site' ? <Sites store={store} selectedId={selectedId} onOpen={openItem} />
    : which === 'person' ? <People store={store} selectedId={selectedId} onOpen={openPerson} />
    : which === 'trash' ? <Trash store={store} />
    : which === 'stats' ? <Stats store={store} onOpen={openItem} />
    : which === 'review' ? <Review store={store} onDone={() => openList('later')} onAddPerson={addPerson} />
    : <List key={typeof which === 'string' ? which : 'f:' + which.filter} store={store} which={which} selectedId={selectedId} onOpen={openItem}
        selected={picked} onToggle={toggle} />;

  return (
    <div className={'app' + (which === 'review' || which === 'stats' ? ' wide' : '')} data-view={dataView}>
      <RegisterSW />
      <Sidebar counts={view.counts} filters={view.filters} active={which} unlocked={mode.unlocked}
        onOpen={openList} onAdd={() => setAddOpen(true)} onPalette={() => setPaletteOpen(true)} onLock={onLock}
        reloading={reloading} onReload={onReload} />
      <Home counts={view.counts} filters={view.filters} recent={view.recent} unlocked={mode.unlocked}
        onOpen={openList} onItem={openItem} onAdd={() => setAddOpen(true)} onPalette={() => setPaletteOpen(true)} onLock={onLock}
        reloading={reloading} onReload={onReload} memory={view.memory} onDice={onDice} />
      <section className="list" key={'l' + toHash({ view: 'list', which })}>
        <header className="bar">
          <h2 className="label">{listName(which)}</h2>
        </header>
        {middle}
      </section>
      <section className="detail" key={'d' + (selectedId ?? '')}>
        <header className="bar" />
        {!itemHidden && route.view === 'item' && <Detail store={store} id={route.id} onPerson={openPerson} onItem={openItem} onDeleted={() => history.back()} />}
        {!personHidden && route.view === 'person' && <PersonPage store={store} id={route.id} onOpen={openItem} />}
      </section>
      {pin && <Lock change={pin === 'change'} onClose={() => setPin(null)} />}
      <Add open={addOpen} onClose={() => setAddOpen(false)} isPrivate={mode.unlocked && mode.scope !== 'public'} filmHosts={filmHosts(store)}
        onSaved={(id, existed, kind) => {
          if (kind === 'person') { if (existed) openPerson(id); }
          else if (kind === 'note') { setAddOpen(false); openItem(id); }
          else { if (existed) openItem(id); }
        }} />
      <Palette open={paletteOpen} onClose={() => setPaletteOpen(false)} store={store} selection={targets}
        openItem={openItem} openPerson={openPerson} commands={commands} />
      {picked.size > 0 && <SelectionBar ids={[...picked]} store={store} onClear={() => setPicked(new Set())} />}
      {tagFor && (
        <div className="scrim" onClick={() => setTagFor(null)}>
          <div className="tagsheet" onClick={(e) => e.stopPropagation()}>
            <TagInput store={store} onPick={(n) => { void addTag(tagFor, n); setTagFor(null); }} onClose={() => setTagFor(null)} />
          </div>
        </div>
      )}
      <UndoToast />
    </div>
  );
}
