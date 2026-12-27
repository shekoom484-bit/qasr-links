import { DatabaseSync } from 'node:sqlite';

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS links (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      code       TEXT    NOT NULL UNIQUE,
      url        TEXT    NOT NULL,
      active     INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      expires_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS clicks (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id      INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
      ts           INTEGER NOT NULL,
      referer_host TEXT,
      device       TEXT    NOT NULL DEFAULT 'desktop',
      is_bot       INTEGER NOT NULL DEFAULT 0,
      ip_hash      TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_clicks_link_ts ON clicks (link_id, ts);
  `);
}
