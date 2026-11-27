-- R24: add channel to collections, aliases and merged_into to sites
alter table collections add column channel text not null default '';
alter table sites add column aliases text[] not null default '{}';
alter table sites add column merged_into text;
