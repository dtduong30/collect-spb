import { describe, expect, it } from 'vitest';
import { inferFormat, isPlaylist } from '../lib/parse';
import { testDb } from './helpers';

describe('playlist format', () => {
  it('detects YouTube and Spotify playlists, keeps single videos as clips', () => {
    const none = new Set<string>();
    expect(inferFormat('https://www.youtube.com/playlist?list=PLabc', none)).toBe('playlist');
    expect(inferFormat('https://youtube.com/watch?v=x1&list=PLabc', none)).toBe('playlist');
    expect(inferFormat('https://m.youtube.com/watch?v=x1&list=PLabc&index=3', none)).toBe('playlist');
    expect(inferFormat('https://music.youtube.com/playlist?list=OLAK5', none)).toBe('playlist');
    expect(inferFormat('https://youtu.be/x1?list=PLabc', none)).toBe('playlist');
    expect(inferFormat('https://open.spotify.com/playlist/37i9dQ', none)).toBe('playlist');
    expect(inferFormat('https://www.youtube.com/watch?v=x1', none)).toBe('clip');
    expect(inferFormat('https://youtu.be/x1', none)).toBe('clip');
    expect(inferFormat('https://drive.google.com/drive/folders/abc', none)).toBe('folder');
    expect(isPlaylist('not a url')).toBe(false);
  });

  it('the database accepts format playlist after 013', async () => {
    const db = await testDb();
    await db.query(`insert into items (id, kind, title, url, url_canon, private, tags, people, note, sources, added_at, format, status, rating,
      link_state, link_checked_at, link_fail_count, fetched_title, review, updated_at, seq) values
      ('p1', 'watch', 'List', null, null, false, '{}', '{}', '', '[]', now(), 'playlist', 'later', null, null, null, 0, null, false, now(), nextval('change_seq'))`);
    const [r] = await db.query<{ format: string }>(`select format from items where id = 'p1'`);
    expect(r.format).toBe('playlist');
    await expect(db.query(`update items set format = 'nope' where id = 'p1'`)).rejects.toThrow();
  });
});
