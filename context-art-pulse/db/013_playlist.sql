-- Fifth watch format: playlist (a YouTube/Spotify list of videos), next to film, series, clip, folder (2026-12-03).
-- Run on every database BEFORE deploying code that writes it: the old check rejects 'playlist'.
alter table items drop constraint if exists items_format_check;
alter table items add constraint items_format_check check (format in ('film', 'series', 'clip', 'folder', 'playlist'));
