-- Sealed things only. No table holds a name, a number, a kind or a figure: ids, revisions, times and ciphertext.
CREATE TABLE idx  (n INTEGER PRIMARY KEY, iv TEXT NOT NULL, ct TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE keys (kv INTEGER PRIMARY KEY, doc TEXT NOT NULL, at TEXT NOT NULL);
-- one row a revision; old_at is when a newer one, or a deletion, took its place. Kept 30 days after that.
CREATE TABLE rec  (id TEXT NOT NULL, rev INTEGER NOT NULL, iv TEXT NOT NULL, ct TEXT NOT NULL, at TEXT NOT NULL, old_at TEXT, PRIMARY KEY (id, rev));
CREATE INDEX rec_now ON rec (old_at);
-- a sealed file's row; the bytes are in R2 under f/<id>. old_at is set until a record names it, and again once none does.
CREATE TABLE file (id TEXT PRIMARY KEY, size INTEGER NOT NULL, at TEXT NOT NULL, old_at TEXT);
-- a write made on an old copy puts a NULL here, which D1 refuses, and the whole batch with it
CREATE TABLE guard (ok INTEGER NOT NULL);
