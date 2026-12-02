-- Hand edits in the Neon console reach every device (author's call, 2026-12-02).
-- Devices only pull rows whose seq moved past their cursor, and they never hear about a row that is gone.
--
-- 1. An UPDATE that leaves seq alone (a hand edit) gets a new seq, and updated_at = now() unless it set updated_at
--    itself. Every app/server write sets seq = nextval('change_seq'), so those pass through unchanged.
-- 2. A DELETE becomes a soft delete (deleted_at), so devices hide the row instead of keeping a ghost copy that a
--    later edit would push back in. For a real purge: alter table <t> disable trigger ap_soft_delete; ... enable.

create or replace function ap_touch() returns trigger language plpgsql as $$
begin
  if new.seq = old.seq then
    new.seq := nextval('change_seq');
    if new.updated_at = old.updated_at then new.updated_at := now(); end if;
  end if;
  return new;
end $$;

create or replace function ap_soft_delete() returns trigger language plpgsql as $$
begin
  execute format(
    'update %I set deleted_at = coalesce(deleted_at, now()), updated_at = now(), seq = nextval(''change_seq'') where id = $1',
    tg_table_name) using old.id;
  return null; -- skip the delete itself
end $$;

do $$
declare t text;
begin
  foreach t in array array['items', 'watch_logs', 'people', 'tags', 'saved_filters'] loop
    execute format('drop trigger if exists ap_touch on %I', t);
    execute format('create trigger ap_touch before update on %I for each row execute function ap_touch()', t);
    execute format('drop trigger if exists ap_soft_delete on %I', t);
    execute format('create trigger ap_soft_delete before delete on %I for each row execute function ap_soft_delete()', t);
  end loop;
end $$;
