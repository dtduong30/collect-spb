import { readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { fold } from './fold';

/** RFC 4180 CSV parser: quotes, "" escapes, commas/newlines in quotes, strips BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };
  while (i < src.length) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { pushField(); i++; continue; }
    if (c === '\n') { pushRow(); i++; continue; }
    if (c === '\r') { if (src[i + 1] === '\n') i++; pushRow(); i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length > 0) pushRow();
  return rows;
}

/** Column key for header matching (folded, no spaces). */
const colKey = (key: string): string => fold(key).replace(/\s+/g, '');

export type NotionDb = 'movies' | 'shows' | 'youtube';
export type NotionStatus = 'later' | 'watching' | 'done';

export type NotionRow = {
  db: NotionDb;
  name: string;
  status: NotionStatus | null;
  rating: number | null;
  watchedOn: string | null;
  tags: string[];
  genre: string[];
  link: string | null;
  pos: number;
};

const STATUS_MAP: Record<string, NotionStatus> = {
  'chua xem': 'later',
  'dang xem': 'watching',
  'da xem': 'done',
};

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

const clean = (s: string): string => (s ?? '').trim();
const toStatus = (s: string): NotionStatus | null => STATUS_MAP[fold(s)] ?? null;

const toRating = (s: string): number | null => {
  const n = Number(clean(s));
  if (!Number.isFinite(n) || n < 1 || n > 10) return null;
  return n;
};

const toWatchedOn = (s: string): string | null => {
  const m = clean(s).match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  if (!m) return null;
  const mon = MONTHS[m[1].toLowerCase()];
  if (!mon) return null;
  const day = String(Number(m[2])).padStart(2, '0');
  const month = String(mon).padStart(2, '0');
  return `${m[3]}-${month}-${day}`;
};

const FILE_RE = /^(.*) ([0-9a-f]+)_all\.csv$/;
const DB_PREFIX: Record<string, NotionDb> = {
  'movies films': 'movies',
  movies: 'movies',
  shows: 'shows',
  'youtube videos': 'youtube',
  youtube: 'youtube',
};

/**
 * Reads every `<Name> <hex>_all.csv` under `dir` (recursively), parses them,
 * and returns an array of NotionRow. Returns [] if dir is missing.
 */
export function readNotion(dir: string): NotionRow[] {
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith('_all.csv')) files.push(p);
    }
  };
  try { walk(dir); } catch { return []; }

  const rows: NotionRow[] = [];
  for (const f of files.sort()) {
    const m = basename(f).match(FILE_RE);
    if (!m) continue;
    const db = DB_PREFIX[fold(m[1])];
    if (!db) continue;

    const grid = parseCsv(readFileSync(f, 'utf8'));
    const header = grid[0] ?? [];
    const col = (key: string): number => header.findIndex((h) => colKey(h) === colKey(key));

    let pos = 0;
    for (const dataRow of grid.slice(1)) {
      const r = dataRow ?? [];
      const value = (key: string): string => {
        const i = col(key);
        return i >= 0 ? r[i] ?? '' : '';
      };
      const name = clean(value('name'));
      if (!name) { pos += 1; continue; }

      const status = toStatus(value('status'));
      const rating = toRating(value('rating'));
      const watchedOn = db === 'movies' || db === 'youtube' ? toWatchedOn(value('date watched')) : null;
      const tags = splitList(value('tags'));
      const genreRaw = value('genre');
      const genre = genreRaw ? splitList(genreRaw) : [];

      const linkRaw = value('link') || value('links') || value('source');
      const link = linkRaw ? linkRaw : null;

      rows.push({
        db,
        name,
        status,
        rating,
        watchedOn,
        tags,
        genre,
        link,
        pos,
      });
      pos += 1;
    }
  }
  return rows;
}

const splitList = (s: string): string[] => clean(s).split(',').map((x) => x.trim()).filter(Boolean);