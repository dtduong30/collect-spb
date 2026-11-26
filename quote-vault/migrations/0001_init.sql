CREATE TABLE collections (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE threads (thread_id TEXT PRIMARY KEY, name TEXT NOT NULL,
  collection_id INTEGER NOT NULL REFERENCES collections(id), cursor TEXT NOT NULL DEFAULT '0');
CREATE TABLE quotes (id TEXT PRIMARY KEY, collection_id INTEGER NOT NULL REFERENCES collections(id),
  text TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', author TEXT, source_at TEXT NOT NULL,
  channel_id TEXT, reacted INTEGER NOT NULL DEFAULT 1, updated_at TEXT);
CREATE INDEX quotes_pending ON quotes(reacted) WHERE reacted = 0;
INSERT INTO collections (name) VALUES ('Inbox');
