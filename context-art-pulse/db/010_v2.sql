-- spec §6.2 (v2): drop v1 schema and its tables, then create the v2 schema.
drop table if exists items, people, tags, sites, collections, discord_posts, person_threads, site_posts, discord_queue cascade;
drop sequence if exists change_seq;

create sequence change_seq;            -- every write sets seq = nextval('change_seq')

-- Tables first (order matters: watch_logs references items)
create table items (
  id text primary key,                 -- ULID, generated on the device
  kind text not null check (kind in ('watch', 'site', 'note')),
  title text not null,
  url text, url_canon text,
  private boolean not null default false,
  tags text[] not null default '{}',
  people text[] not null default '{}',
  note text not null default '',
  archived boolean not null default false,
  sources jsonb not null default '[]',
  added_at timestamptz not null,
  format text check (format in ('film', 'series', 'clip', 'folder')),
  code text,
  status text check (status in ('later', 'watching', 'done')),
  rating int check (rating between 1 and 10),
  keyword text,
  link_state text check (link_state in ('alive', 'dead', 'unknown')),
  link_checked_at timestamptz,
  link_fail_count int not null default 0,
  fetched_title text,
  review boolean not null default false,
  updated_at timestamptz not null, deleted_at timestamptz,
  seq bigint not null
);
create unique index on items (url_canon) where url_canon is not null and deleted_at is null;
create unique index on items (code) where code is not null and deleted_at is null;
create index on items using gin (people);
create index on items using gin (tags);
create index on items (seq);

create table watch_logs (
  id text primary key,
  item_id text not null references items(id),
  watched_on date not null,
  rating int check (rating between 1 and 10),
  rewatch boolean not null default false,
  note text not null default '',
  updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null
);

create table people   (id text primary key, name text not null, aliases text[] not null default '{}',
                       merged_into text, note text not null default '', links text[] not null default '{}',
                       private boolean not null default false,
                       updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null);
create table tags     (id text primary key, name text not null, aliases text[] not null default '{}',
                       merged_into text, updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null);
create table saved_filters (
  id text primary key, name text not null,
  query jsonb not null default '{}',
  private boolean not null default false,
  position int not null default 0,
  updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null
);
