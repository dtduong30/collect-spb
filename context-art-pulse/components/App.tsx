'use client';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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
import Folders from './Folders';
import People from './People';
import Detail from './Detail';
import ItemMenu from './ItemMenu';
import ListBar from './ListBar';
import { BackIcon, BookmarkIcon, EyeIcon, HomeIcon, PlusIcon, SearchIcon } from './Icons';
import { pushRecent } from '@/lib/recent';
import PersonPage from './PersonPage';
import Review from './Review';
import Add from './Add';
import Palette from './Palette';
import SelectionBar from './SelectionBar';
import TagInput from './TagInput';
import UndoToast from './UndoToast';
import Trash from './Trash';
import Stats from './Stats';

const NO_ITEMS: never[] = [];
/** setPicked updater: keep the same empty Set so memoized children see no change */
const clearPicked = (s: Set<string>) => (s.size ? new Set<string>() : s);
type AddKind = 'watch' | 'site' | 'person' | 'note';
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
  const [addKind, setAddKind] = useState<AddKind | undefined>();
  const [palette, setPalette] = useState<null | 'search' | 'commands'>(null);
  const [selecting, setSelecting] = useState(false);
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); // ⌘K Tìm, ⌘⇧K Lệnh (GitHub's pair); the same combo again closes it
        const want = e.shiftKey ? 'commands' : 'search';
        setPalette((p) => (p === want ? null : want));
      }
      else if (e.key === 'Escape' && picked.size) setPicked(new Set());
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [picked]);
  useEffect(() => { setPicked(clearPicked); setSelecting(false); }, [route.view === 'list' || route.view === 'home' ? toHash(route) : '']);
  useEffect(() => { if (route.view === 'item') pushRecent(route.id); }, [route.view === 'item' ? route.id : '']);
  useEffect(() => startSyncTriggers(), []);
  // iPhone: swipe right from the left edge goes back (no back buttons). The page follows the finger.
  useEffect(() => {
    // the moving section only: a custom property on .app would restyle every row of the hidden list on each touchmove
    const app = () => document.querySelector<HTMLElement>(".app[data-view='list'] > .list, .app[data-view='detail'] > .detail");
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
    setPicked(clearPicked);
  }, [mode.unlocked, mode.scope]);

  // Each history entry remembers how many steps back its ‹ button goes: a list goes up to Home, an item or
  // person goes up to the list it was opened from (route.from), past any item → item hops in between.
  // `h` = steps back to Home (tab bar), so a list opened from a detail still goes ‹ to Home; 0 on a deep link: never walk out of the app.
  const go = (r: Route, replace?: boolean) => {
    if (toHash(r) === (location.hash || '#/')) return;
    const cur: number = history.state?.up ?? 0;
    const inDetail = route.view === 'item' || route.view === 'person';
    const sameDetail = inDetail && (r.view === 'item' || r.view === 'person');
    // replacing the current entry keeps its ‹ distance; a new entry is one step further
    const h = r.view === 'home' ? 0 : replace && sameDetail ? (history.state?.h ?? 0) : (history.state?.h ?? 0) + 1;
    const up = r.view === 'home' ? 0 : r.view === 'list' ? h : replace && sameDetail ? cur : inDetail ? cur + 1 : 1;
    if (replace && sameDetail) {
      history.replaceState({ up, h }, '', toHash(r));
      setRoute(r);
    } else {
      location.hash = toHash(r);
      history.replaceState({ up, h }, '');
    }
  };
  // tab tapped again: scroll its view to the top (iOS)
  const toTop = () => document.querySelector(`.app > .${route.view === 'home' ? 'home' : 'list'}`)?.scrollTo({ top: 0, behavior: 'smooth' });
  const tabList = (w: ListWhich) => (route.view === 'list' && route.which === w ? toTop() : openList(w));
  const goHome = () => { const n = history.state?.h; if (n) history.go(-n); else go({ view: 'home' }); };
  // ‹ button; a deep link has no history to walk back, so it swaps in the target instead
  const goUp = (to: Route) => { const n = history.state?.up; if (n) history.go(-n); else location.replace(toHash(to)); };
  const openList = (w: ListWhich) => go({ view: 'list', which: w });
  const openItem = (id: string) => go({ view: 'item', id, from: route.view === 'item' || route.view === 'person' ? route.from : route });
  const openItemReplace = (id: string) => go({ view: 'item', id, from: route.view === 'item' || route.view === 'person' ? route.from : route }, true);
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
  // List is memoized: hand it callbacks that keep their identity and call the latest closures
  const latestCbs = useRef({ openItem, openItemReplace, toggle });
  latestCbs.current = { openItem, openItemReplace, toggle };
  const stable = useMemo(() => ({
    openItem: (id: string) => latestCbs.current.openItem(id),
    openItemReplace: (id: string) => latestCbs.current.openItemReplace(id),
    toggle: (id: string) => latestCbs.current.toggle(id),
  }), []);
  const hosts = useMemo(() => (store ? filmHosts(store) : new Set<string>()), [store?.items]);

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
  // Locking (or the 5-minute idle lock) while a 🔒 item/person is open keeps the page and asks for the PIN instead of
  // jumping to a list that may now be empty; unlocking shows it again.
  const lockedHere = (itemHidden && !!item && !item.deletedAt || personHidden && !!selectedId && !!store?.people.get(selectedId)) && !mode.unlocked;
  const openPerson = (id: string) => go({ view: 'person', id, from: route.view === 'item' || route.view === 'person' ? route.from : route });
  const dataView = route.view === 'home' ? 'home' : route.view === 'list' ? 'list' : 'detail';
  const targets = useMemo(
    () => (picked.size ? [...picked] : selectedId && route.view === 'item' ? [selectedId] : []),
    [picked, selectedId, route.view],
  );
  // ponytail: the saved-filter name still uses the native prompt; TagInput-style field if it feels wrong
  const commands = useMemo(() => !store ? [] : commandList({
    open: go, addOpen: () => { setAddKind(undefined); setAddOpen(true); }, unlocked: mode.unlocked, lock: onLock, reload: () => { void onReload(); },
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
    : which === 'folder' ? <Folders store={store} selectedId={selectedId} onOpen={openItem} />
    : <List key={typeof which === 'string' ? which : 'f:' + which.filter} store={store} which={which} selectedId={selectedId} onOpen={stable.openItem}
        onOpenReplace={stable.openItemReplace}
        selected={picked} onToggle={stable.toggle} selecting={selecting} />;
  const shown = typeof which === 'string' ? (view.counts as unknown as Record<string, number>)[which] : view.counts.filters[which.filter];
  const emptyHere = shown === 0 && which !== 'review';
  const canSelect = typeof which !== 'string' || which === 'later' || which === 'watching' || which === 'note';
  const addHere = (w: ListWhich) => { setAddKind(w === 'site' || w === 'note' || w === 'person' ? w : 'watch'); setAddOpen(true); };
  const addAny = () => { setAddKind(undefined); setAddOpen(true); };
  const search = () => setPalette('search');

  return (
    <div className={'app' + (which === 'review' || which === 'stats' ? ' wide' : '') + (picked.size ? ' selbar' : '')} data-view={dataView}>
      <RegisterSW />
      <Sidebar counts={view.counts} filters={view.filters} active={which} unlocked={mode.unlocked}
        onOpen={openList} onAdd={addAny} onPalette={search} onCommands={() => setPalette('commands')} onLock={onLock}
        reloading={reloading} onReload={onReload} />
      <Home counts={view.counts} filters={view.filters} recent={view.recent} unlocked={mode.unlocked}
        onOpen={openList} onItem={openItem} onCommands={() => setPalette('commands')} onLock={onLock}
        memory={view.memory} onDice={onDice} />
      <section className="list" key={'l' + toHash({ view: 'list', which })}>
        <ListBar title={listName(which)} onBack={() => goUp({ view: 'home' })}
          selecting={selecting} onSelect={canSelect ? () => { if (selecting) setPicked(new Set()); setSelecting(!selecting); } : undefined} />
        {middle}
        {emptyHere && (
          <div className="empty-state">
            {mode.unlocked ? <p>Chưa có gì ở đây.</p> : <>
              <p>Không thấy gì khi đang khoá.</p>
              <button type="button" className="pill" onClick={() => setPin('enter')}>🔒 Mở khoá</button>
            </>}
          </div>
        )}
      </section>
      <section className="detail" key={'d' + (selectedId ?? '')}>
        <header className="bar">
          {(route.view === 'item' || route.view === 'person') && (
            <button type="button" className="nav-back" onClick={() => goUp(route.from)}>
              <BackIcon size={22} />{route.from.view === 'home' ? 'Home' : listName(listOfRoute(route.from))}
            </button>
          )}
          {!itemHidden && route.view === 'item' && item && <ItemMenu item={item} onDeleted={() => goUp(route.from)} />}
        </header>
        {!itemHidden && route.view === 'item' && <Detail store={store} id={route.id} onPerson={openPerson} onItem={openItem} />}
        {!personHidden && route.view === 'person' && <PersonPage store={store} id={route.id} onOpen={openItem} />}
        {lockedHere && (
          <div className="empty-state locked">
            <p>🔒 Đang khoá</p>
            <button type="button" className="pill" onClick={() => setPin('enter')}>Mở khoá</button>
          </div>
        )}
      </section>
      {pin && <Lock change={pin === 'change'} onClose={() => setPin(null)} />}
      <Add open={addOpen} startKind={addKind} onClose={() => setAddOpen(false)} isPrivate={mode.unlocked && mode.scope !== 'public'} filmHosts={hosts} items={store?.items ?? NO_ITEMS}
        onSaved={(id, existed, kind) => {
          if (kind === 'person') { if (existed) openPerson(id); }
          else if (kind === 'note') { setAddOpen(false); openItem(id); }
          else { if (existed) openItem(id); }
        }} />
      <Palette open={!!palette} mode={palette ?? 'search'} onMode={setPalette} onClose={() => setPalette(null)} store={store} selection={targets}
        openItem={openItem} openPerson={openPerson} commands={commands} />
      {picked.size > 0 && <SelectionBar ids={[...picked]} store={store} onClear={() => { setPicked(new Set()); setSelecting(false); }} />}
      {tagFor && (
        <div className="scrim" onClick={() => setTagFor(null)}>
          <div className="tagsheet" onClick={(e) => e.stopPropagation()}>
            <TagInput store={store} onPick={(n) => { void addTag(tagFor, n); setTagFor(null); }} onClose={() => setTagFor(null)} />
          </div>
        </div>
      )}
      <nav className="tabbar" aria-label="Tab">
        <button type="button" aria-current={dataView === 'home' ? 'page' : undefined} onClick={() => (dataView === 'home' ? toTop() : goHome())}><HomeIcon size={26} />Home</button>
        <button type="button" aria-current={dataView !== 'home' && which === 'later' ? 'page' : undefined} onClick={() => tabList('later')}><BookmarkIcon size={26} />Sẽ xem</button>
        <button type="button" className="tab-add" onClick={() => (dataView === 'home' ? addAny() : addHere(which))} aria-label="Thêm mục"><PlusIcon size={28} /></button>
        <button type="button" aria-current={dataView !== 'home' && which === 'done' ? 'page' : undefined} onClick={() => tabList('done')}><EyeIcon size={26} />Đã xem</button>
        <button type="button" onClick={search}><SearchIcon size={26} />Tìm</button>
      </nav>
      <UndoToast />
    </div>
  );
}
