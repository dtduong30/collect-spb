import type { Route } from './route';
import type { Store } from './views';
import type { Kind } from './types';
import { fold } from './fold';
import { archive, markWatched, setStatus } from './actions';

export type Command = {
  id: string;
  label: string;
  terms: string[];
  needs: 'none' | 'selection';
  run: (ids: string[]) => Promise<void> | void;
};

/** Folded prefix match on label + terms. Empty q → all commands. */
export function matchCommands(cmds: Command[], q: string): Command[] {
  const t = fold(q);
  if (!t) return [...cmds];
  return cmds.filter((c) => {
    const lab = fold(c.label);
    if (lab.startsWith(t)) return true;
    return c.terms.some((term) => term.startsWith(t));
  });
}

/** Drops `needs: 'selection'` commands when `ids` is empty. */
export function available(cmds: Command[], ids: string[]): Command[] {
  if (ids.length > 0) return [...cmds];
  return cmds.filter((c) => c.needs !== 'selection');
}

/** Post ids to /api/links in chunks of 20, reporting progress via onProgress. */
export async function postLinkChecks(
  ids: string[],
  onProgress: (done: number, total: number) => void,
  fetcher = fetch
): Promise<void> {
  const total = ids.length;
  const CHUNK = 20;
  let done = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    await fetcher('/api/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: chunk }),
    });
    done += chunk.length;
    onProgress(done, total);
  }
}

/** Serialize the five Dexie tables into one JSON string. */
export function exportJson(store: Store): string {
  return JSON.stringify({
    items: store.items,
    watch_logs: store.logs,
    people: [...store.people.values()],
    tags: [...store.tags.values()],
    saved_filters: store.filters,
  });
}

/** Built-in commands. Item commands act on `ids` (the selection, or the open item when nothing is selected). */
export function commandList(ctx: {
  unlocked: boolean;
  open: (r: Route) => void;
  addOpen: () => void;
  /** the 🔒 button: locks when unlocked, opens the PIN pad when locked */
  lock: () => void;
  reload: () => void;
  checkLinks: (ids: string[]) => Promise<void>;
  pin: () => void;
  exportData: () => Promise<void>;
  exportCsv: () => void;
  logout: () => void;
  saveFilter: () => void;
  tag: (ids: string[]) => void;
  kind: (ids: string[], kind: Kind) => void;
  togglePrivate: (ids: string[]) => Promise<void>;
}): Command[] {
  return [
    { id: 'add', label: 'Thêm', terms: ['them', 'add'], needs: 'none', run: () => ctx.addOpen() },
    { id: 'watched', label: 'Đã xem', terms: ['da xem', 'xem'], needs: 'selection', run: async (ids) => { for (const id of ids) await markWatched(id); } },
    { id: 'later', label: 'Sẽ xem', terms: ['se xem', 'later'], needs: 'selection', run: (ids) => setStatus(ids, 'later') },
    { id: 'watching', label: 'Đang xem', terms: ['dang xem', 'watching'], needs: 'selection', run: (ids) => setStatus(ids, 'watching') },
    { id: 'kind-watch', label: 'Đổi loại: Xem', terms: ['doi loai xem', 'kind xem'], needs: 'selection', run: (ids) => ctx.kind(ids, 'watch') },
    { id: 'kind-site', label: 'Đổi loại: Site', terms: ['doi loai site', 'kind site'], needs: 'selection', run: (ids) => ctx.kind(ids, 'site') },
    { id: 'kind-note', label: 'Đổi loại: Note', terms: ['doi loai note', 'kind note'], needs: 'selection', run: (ids) => ctx.kind(ids, 'note') },
    { id: 'tag', label: 'Tag', terms: ['tag'], needs: 'selection', run: (ids) => ctx.tag(ids) },
    { id: 'private', label: '🔒', terms: ['an', 'khoa', 'rieng'], needs: 'selection', run: (ids) => ctx.togglePrivate(ids) },
    { id: 'archive', label: 'Lưu trữ', terms: ['luu tru', 'archive'], needs: 'selection', run: (ids) => archive(ids) },
    { id: 'filter', label: 'Lưu bộ lọc', terms: ['luu bo loc', 'filter'], needs: 'none', run: () => ctx.saveFilter() },
    { id: 'links', label: 'Kiểm tra link', terms: ['kiem tra link', 'links'], needs: 'selection', run: (ids) => ctx.checkLinks(ids) },
    { id: 'review', label: 'Dọn', terms: ['don', 'review'], needs: 'none', run: () => ctx.open({ view: 'list', which: 'review' }) },
    { id: 'stats', label: 'Thống kê', terms: ['thong ke', 'stats'], needs: 'none', run: () => ctx.open({ view: 'list', which: 'stats' }) },
    { id: 'trash', label: 'Đã xoá', terms: ['da xoa', 'thung rac', 'trash'], needs: 'none', run: () => ctx.open({ view: 'list', which: 'trash' }) },
    { id: 'reload', label: 'Tải lại từ server', terms: ['tai lai', 'reload', 'server'], needs: 'none', run: () => ctx.reload() },
    { id: 'lock', label: ctx.unlocked ? 'Khoá' : 'Mở khoá', terms: ctx.unlocked ? ['khoa', 'lock'] : ['mo khoa', 'khoa', 'unlock', 'pin'], needs: 'none', run: () => ctx.lock() },
    { id: 'pin', label: 'Đổi PIN', terms: ['doi pin', 'pin'], needs: 'none', run: () => ctx.pin() },
    { id: 'export', label: 'Xuất', terms: ['xuat', 'export'], needs: 'none', run: () => ctx.exportData() },
    { id: 'export-csv', label: 'Xuất CSV', terms: ['xuat csv', 'csv'], needs: 'none', run: () => ctx.exportCsv() },
    { id: 'logout', label: 'Đăng xuất', terms: ['dang xuat', 'logout'], needs: 'none', run: () => ctx.logout() },
  ];
}
