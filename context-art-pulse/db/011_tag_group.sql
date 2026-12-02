-- Tag groups (Thể loại · Quốc gia · Cảm giác · Khác). NULL = not chosen by the author: the app guesses from the name.
alter table tags add column if not exists grp text check (grp in ('genre', 'country', 'mood', 'other'));
