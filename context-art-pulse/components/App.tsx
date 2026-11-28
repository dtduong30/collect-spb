'use client';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, update } from '@/lib/local';
import * as mode from '@/lib/mode';
import { lazySearch } from '@/lib/search';
import { personPageOk, sitePageOk } from '@/lib/selectors';
import { startSyncTriggers } from '@/lib/sync-client';
import type { Collection, Person, Site, Tag } from '@/lib/types';
import Detail from './Detail';
import Header from './Header';
import Inbox from './Inbox';
import QuickAdd from './QuickAdd';
import RegisterSW from './RegisterSW';
import Settings from './Settings';
import ItemList from './ItemList';
import TabBar, { type Tab } from './TabBar';
import Nguoi from './Nguoi';
import Nguon from './Nguon';
import Xem from './Xem';

export type Ctx = { people: Map<string, Person>; tags: Map<string, Tag>; sites: Map<string, Site>; collections: Map<string, Collection> };

const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));

export default function App() {
  const m = useSyncExternalStore(mode.subscribe, mode.getSnapshot, mode.getSnapshot);
  const items = useLiveQuery(() => db.items.toArray(), [], []);
  const people = useLiveQuery(() => db.people.toArray(), [], []);
  const tags = useLiveQuery(() => db.tags.toArray(), [], []);
  const sites = useLiveQuery(() => db.sites.toArray(), [], []);
  const collections = useLiveQuery(() => db.collections.toArray(), [], []);
  const [tab, setTab] = useState<Tab>('xem');
  const [personId, setPersonId] = useState<string | null>(null);
  const [siteId, setSiteId] = useState<string | null>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleted, setDeleted] = useState<string | null>(null); // item id the 8 s "Đã xoá · Hoàn tác" bar can bring back
  const [undoErr, setUndoErr] = useState('');
  const qRef = useRef<HTMLInputElement>(null);

  useEffect(() => startSyncTriggers(), []);
  useEffect(() => { if (!undoErr) return; const t = setTimeout(() => setUndoErr(''), 8000); return () => clearTimeout(t); }, [undoErr]);
  useEffect(() => { if (!deleted) return; const t = setTimeout(() => setDeleted(null), 8000); return () => clearTimeout(t); }, [deleted]);
  // soft delete (deletedAt syncs; the server takes any Discord post down); undo clears it again
  const del = async (id: string) => {
    try { await update('items', id, (c) => ({ ...c, deletedAt: new Date().toISOString() })); setSelId(null); setUndoErr(''); setDeleted(id); }
    catch { setUndoErr('Không xoá được, thử lại.'); }
  };
  const undoDel = async () => {
    const id = deleted;
    setDeleted(null);
    if (id) try { await update('items', id, (c) => ({ ...c, deletedAt: null })); } catch { setUndoErr('Không hoàn tác được, thử lại.'); }
  };
  useEffect(() => {
    const touch = () => mode.touch();
    const idle = () => mode.checkIdle(); // timers stop while a PWA is suspended
    const key = (e: KeyboardEvent) => {
      touch();
      const typing = (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]');
      if (e.key === '/' && !typing) { e.preventDefault(); qRef.current?.focus(); }
      if (e.key === 'n' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setAdding(true); }
      if (e.key === 'Escape' && !typing) setSelId(null);
    };
    addEventListener('pointerdown', touch);
    addEventListener('keydown', key);
    addEventListener('focus', idle);
    document.addEventListener('visibilitychange', idle);
    return () => {
      removeEventListener('pointerdown', touch); removeEventListener('keydown', key);
      removeEventListener('focus', idle); document.removeEventListener('visibilitychange', idle);
    };
  }, []);

  // Maps memoized one by one so a sites-only change keeps the search index's inputs identical.
  const peopleM = useMemo(() => byId(people), [people]);
  const tagsM = useMemo(() => byId(tags), [tags]);
  const collectionsM = useMemo(() => byId(collections), [collections]);
  const sitesM = useMemo(() => byId(sites), [sites]);
  const ctx: Ctx = useMemo(() => ({ people: peopleM, tags: tagsM, sites: sitesM, collections: collectionsM }), [peopleM, tagsM, sitesM, collectionsM]);
  // `m` in deps: visible() reads the mode, so lists and search re-run when it changes.
  const vis = useMemo(() => items.filter(mode.visible), [items, m]);
  const runSearch = useMemo(() => lazySearch(), []); // index is built on the first non-empty query, never at launch
  const results = useMemo(() => runSearch(items, ctx, q, mode.visible), [runSearch, items, ctx, q, m]);

  // Locking (or a sync deleting the row) closes a detail that is no longer visible.
  // A person/site page that is no longer visible (locked to SFW, row deleted) falls back to the list and is cleared.
  const pPage = personPageOk(vis, personId, ctx.people) ? personId : null;
  const sPage = sitePageOk(vis, siteId, ctx.sites) ? siteId : null;
  useEffect(() => { if (personId && !pPage) setPersonId(null); if (siteId && !sPage) setSiteId(null); }, [personId, pPage, siteId, sPage]);
  const sel = selId ? vis.find((i) => i.id === selId) : undefined;
  useEffect(() => { if (selId && !sel) setSelId(null); }, [selId, sel]);

  // Leaving a space (or opening a person/site page) also leaves the vault and any sub-page.
  const go = (t: Tab, person: string | null = null, site: string | null = null, channel: string | null = null, thread: string | null = null) => {
    setTab(t); setQ(''); setPersonId(person); setSiteId(site); setChannel(channel ?? null); setThread(thread ?? null); mode.closeVault();
    if (innerWidth < 900) setSelId(null);
  };
  const openPerson = (id: string) => go('nguoi', id);
  const openSite = (id: string) => go('nguon', null, id);
  const openChannel = (id: string) => go('nguon', null, null, id);
  const openThread = (id: string) => go('nguon', null, null, null, id);
  const list = { ctx, selId, onSelect: setSelId };

  return (
    <>
      <RegisterSW />
      <header>
        <Header q={q} setQ={setQ} qRef={qRef} adult={m.mode === 'adult'} onAdd={() => setAdding(true)} />
        <TabBar tab={tab} onTab={(t) => go(t)} />
      </header>
      <div className="wrap">
        <main>
          {results ? (
            <div className="fade">
              {results.people.length > 0 && (
                <>
                  <h3 className="sec"><span>Diễn viên · {results.people.length}</span></h3>
                  <div className="chips">{results.people.slice(0, 8).map((p) => <button key={p.id} type="button" className="chip" onClick={() => openPerson(p.id)}>{p.name}</button>)}</div>
                </>
              )}
              {results.watch.length > 0 && <><h3 className="sec"><span>Xem · {results.watch.length}</span></h3><ItemList items={results.watch.slice(0, 30)} {...list} /></>}
              {results.source.length > 0 && <><h3 className="sec"><span>Nguồn · {results.source.length}</span></h3><ItemList items={results.source.slice(0, 15)} {...list} /></>}
              {!results.people.length && !results.watch.length && !results.source.length && (
                <div className="empty">Không thấy “{q}”{m.mode === 'sfw' ? ' trong chế độ SFW' : ''}.</div>
              )}
            </div>
          ) : tab === 'xem' ? (
            <Xem key={m.mode} /* filters reset on mode change: no 18+ tag chip survives into SFW */ items={vis} tags={tags} {...list} />
          ) : tab === 'nguoi' ? (
            <Nguoi items={vis} personId={pPage} onPerson={openPerson} adult={m.mode === 'adult'} {...list} />
          ) : tab === 'nguon' ? (
            <Nguon items={vis} siteId={sPage} onSite={openSite} adult={m.mode === 'adult'} vaultOpen={m.vaultOpen} {...list} channel={channel} onChannel={openChannel} thread={thread} onThread={openThread} />
          ) : tab === 'caidat' ? (
            <Settings />
          ) : (
            <Inbox items={items} vis={vis} people={people} tags={tags} ctx={ctx} />
          )}
        </main>
        {sel && (
          <aside className="detail">
            <Detail key={sel.id} item={sel} ctx={ctx} onClose={() => setSelId(null)} onPerson={openPerson} onSite={openSite} onDelete={del} />
          </aside>
        )}
      </div>
      <button type="button" className="addb fab" aria-label="Thêm" onClick={() => setAdding(true)}>+</button>
      <div className={deleted || undoErr ? 'undo on' : 'undo'} role="status" aria-hidden={!deleted && !undoErr}>
        {undoErr ? <span className="err">{undoErr}</span> : <>Đã xoá 1 mục · <button type="button" className="btn" tabIndex={deleted ? 0 : -1} onClick={undoDel}>Hoàn tác</button></>}
      </div>
      {adding && <QuickAdd items={items} sites={ctx.sites} collections={ctx.collections} adult={m.mode === 'adult'} onClose={() => setAdding(false)} onOpen={setSelId} />}
    </>
  );
}
