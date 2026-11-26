-- spec §6.2 (v3) verbatim, plus discord_queue.job_key for dedupe
create table items (
  id text primary key,                 -- ULID, generated on the device
  type text not null, kind text not null,
  title text not null, url text, url_canon text, code text,
  people text[] not null default '{}', tags text[] not null default '{}',
  site_id text, collection_id text,
  status text, progress text, note text,
  nsfw boolean not null, secret boolean not null default false,
  inbox text not null default '', archived boolean not null default false,
  fetched_title text, title_fetch text,  -- null|pending|ok|failed|blocked
  title_fetch_attempts int not null default 0,
  post_to_discord boolean not null default false,
  sources jsonb not null default '[]',   -- [{origin, group, raw, pos}] original lines
  added_at timestamptz not null,         -- import order or created time
  updated_at timestamptz not null, deleted_at timestamptz,
  seq bigint not null                    -- server change cursor
);
create unique index on items (url_canon) where url_canon is not null and deleted_at is null;
create unique index on items (code) where code is not null and deleted_at is null;
create index on items using gin (people); create index on items using gin (tags);
create index on items (seq);

create table people   (id text primary key, name text not null, aliases text[] not null default '{}',
                       merged_into text, updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null);
create table tags     (id text primary key, name text not null, grp text not null, aliases text[] not null default '{}',
                       merged_into text, updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null);
create table sites    (id text primary key, name text not null, domains text[] not null, folder boolean not null,
                       nsfw boolean not null, updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null);
create table collections (id text primary key, name text not null, updated_at timestamptz not null, deleted_at timestamptz, seq bigint not null);

create sequence change_seq;            -- every write sets seq = nextval('change_seq')

create table discord_posts (item_id text primary key, channel_id text not null, thread_id text,
                            message_id text, managed boolean not null, posted_hash text, synced_at timestamptz);
create table person_threads (person_id text primary key, thread_id text not null);   -- existing pỏn-corn performer posts
create table site_posts (site_id text primary key, channel_id text not null, thread_id text not null);  -- backfilled site posts
create table discord_queue (id bigserial primary key, item_id text not null, op text not null,  -- upsert|delete
                            attempts int not null default 0, last_error text, created_at timestamptz default now(),
                            job_key text unique);
