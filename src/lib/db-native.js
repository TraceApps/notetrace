/**
 * db-native.js — SQLite database layer for the Capacitor native app.
 *
 * Uses @capacitor-community/sqlite to provide a local SQLite database that
 * mirrors the NoteTrace server schema. All data in standalone (local-only)
 * mode lives here. In server-connected mode the same DB acts as an
 * offline-first cache that the differential sync engine reconciles with
 * the configured server.
 *
 * The local user_id is always 1 (single-user standalone semantics). When
 * connecting to a server the user_id stays 1 locally; the sync layer maps
 * to whatever user the auth token resolves to on the server side.
 *
 * Same SQLiteConnection setup, SCHEMA constant approach, and
 * sync_status / server_id columns on every syncable table as the other
 * TraceApps.
 */

import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import { scrubDatabaseValues } from './server-media.js';
import { isNative } from './platform.js';
import { rowBase } from './field-sync.js';
import { SYNC_FIELDS, SYNC_JSON } from '../../server/lib/sync-fields.js';

export const LOCAL_USER_ID = 1;
const DB_NAME = 'notetrace_local';
const DB_VERSION = 1;

const sqlite = new SQLiteConnection(CapacitorSQLite);
let _db = null;
let _initPromise = null;

// ── Schema ────────────────────────────────────────────────────────────
// Mirrors server/db.js with every ALTER baked into the CREATE so a
// fresh local DB lands at the same shape the live server would land at
// after every migration ran. Adds server_id + sync_status columns on
// every syncable table so the differential sync engine knows which
// rows are dirty and where they map to upstream.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS notes (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id      INTEGER,
    user_id        INTEGER DEFAULT 1,
    title          TEXT NOT NULL DEFAULT '',
    body_md        TEXT NOT NULL DEFAULT '',
    kind           TEXT NOT NULL DEFAULT 'text',
    color          TEXT,
    pinned         INTEGER NOT NULL DEFAULT 0,
    archived       INTEGER NOT NULL DEFAULT 0,
    in_tasks       INTEGER NOT NULL DEFAULT 0,
    read_only      INTEGER NOT NULL DEFAULT 0,
    trashed_at     TEXT,
    reminder_at    TEXT,
    reminder_rrule TEXT,
    reminder_tz    TEXT,
    share_role     TEXT DEFAULT 'owner',
    share_owner    TEXT,
    share_count    INTEGER DEFAULT 0,
    created_at     TEXT DEFAULT (datetime('now')),
    updated_at     TEXT DEFAULT (datetime('now')),
    deleted_at     TEXT DEFAULT NULL,
    server_base TEXT,
    sync_status    TEXT DEFAULT 'synced'
  );
  CREATE INDEX IF NOT EXISTS idx_notes_user    ON notes(user_id);
  CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at);
  CREATE INDEX IF NOT EXISTS idx_notes_server  ON notes(server_id);
  CREATE INDEX IF NOT EXISTS idx_notes_sync    ON notes(sync_status);

  CREATE TABLE IF NOT EXISTS checklist_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id   INTEGER,
    uuid        TEXT NOT NULL UNIQUE,
    user_id     INTEGER DEFAULT 1,
    note_id     INTEGER NOT NULL,
    text        TEXT NOT NULL DEFAULT '',
    checked     INTEGER NOT NULL DEFAULT 0,
    position    REAL NOT NULL DEFAULT 0,
    due_date    TEXT,
    due_repeat  TEXT,
    checked_at  TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    deleted_at  TEXT DEFAULT NULL,
    server_base TEXT,
    sync_status TEXT DEFAULT 'synced'
  );
  CREATE INDEX IF NOT EXISTS idx_items_note   ON checklist_items(note_id);
  CREATE INDEX IF NOT EXISTS idx_items_server ON checklist_items(server_id);
  CREATE INDEX IF NOT EXISTS idx_items_sync   ON checklist_items(sync_status);

  CREATE TABLE IF NOT EXISTS note_attachments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id   INTEGER,
    uuid        TEXT NOT NULL UNIQUE,
    user_id     INTEGER DEFAULT 1,
    note_id     INTEGER NOT NULL,
    url         TEXT NOT NULL DEFAULT '',
    mime        TEXT,
    width       INTEGER,
    height      INTEGER,
    position    REAL NOT NULL DEFAULT 0,
    duration_ms INTEGER,
    extracted_text TEXT,
    summary     TEXT,
    name        TEXT,
    size_bytes  INTEGER,
    preview_url TEXT,
    drawing     TEXT,
    waveform    TEXT,
    segments    TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    deleted_at  TEXT DEFAULT NULL,
    server_base TEXT,
    sync_status TEXT DEFAULT 'synced'
  );
  CREATE INDEX IF NOT EXISTS idx_attachments_note   ON note_attachments(note_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_server ON note_attachments(server_id);
  CREATE INDEX IF NOT EXISTS idx_attachments_sync   ON note_attachments(sync_status);

  CREATE TABLE IF NOT EXISTS labels (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id   INTEGER,
    user_id     INTEGER DEFAULT 1,
    name        TEXT NOT NULL,
    color       TEXT,
    icon        TEXT,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    deleted_at  TEXT DEFAULT NULL,
    server_base TEXT,
    sync_status TEXT DEFAULT 'synced'
  );
  CREATE INDEX IF NOT EXISTS idx_labels_server ON labels(server_id);
  CREATE INDEX IF NOT EXISTS idx_labels_sync   ON labels(sync_status);

  CREATE TABLE IF NOT EXISTS note_labels (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id   INTEGER,
    user_id     INTEGER DEFAULT 1,
    note_id     INTEGER NOT NULL,
    label_id    INTEGER NOT NULL,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    deleted_at  TEXT DEFAULT NULL,
    server_base TEXT,
    sync_status TEXT DEFAULT 'synced',
    UNIQUE (note_id, label_id)
  );
  CREATE INDEX IF NOT EXISTS idx_note_labels_server ON note_labels(server_id);
  CREATE INDEX IF NOT EXISTS idx_note_labels_sync   ON note_labels(sync_status);

  -- Local restore points for this device. Not synced; the server keeps
  -- its own history, including conflict copies.
  CREATE TABLE IF NOT EXISTS note_versions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id     INTEGER NOT NULL,
    title       TEXT NOT NULL DEFAULT '',
    body_md     TEXT NOT NULL DEFAULT '',
    kind        TEXT NOT NULL DEFAULT 'text',
    items_json  TEXT,
    reason      TEXT NOT NULL DEFAULT 'edit',
    created_at  TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_note_versions_note ON note_versions(note_id, created_at);

  -- Settings table — every change writes here first (sync_status='pending'),
  -- the sync engine pushes pending rows to the server, server pull marks
  -- them 'synced' on success. PWA never touches this table.
  CREATE TABLE IF NOT EXISTS user_settings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER DEFAULT 1,
    key         TEXT NOT NULL,
    value       TEXT,
    updated_at  TEXT DEFAULT (datetime('now')),
    deleted_at  TEXT DEFAULT NULL,
    sync_status TEXT DEFAULT 'synced',
    UNIQUE(user_id, key)
  );

  CREATE TABLE IF NOT EXISTS ai_chat_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id   INTEGER,
    user_id     INTEGER DEFAULT 1,
    role        TEXT NOT NULL,
    content     TEXT NOT NULL,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    sync_status TEXT DEFAULT 'synced'
  );
  CREATE INDEX IF NOT EXISTS idx_chat_user ON ai_chat_history(user_id, created_at);

  -- Sync infrastructure tables — not mirrored on the server side.
  CREATE TABLE IF NOT EXISTS sync_meta (
    key   TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS sync_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    synced_at   TEXT DEFAULT (datetime('now')),
    direction   TEXT NOT NULL,
    table_name  TEXT NOT NULL,
    record_id   INTEGER,
    status      TEXT NOT NULL DEFAULT 'ok',
    error       TEXT
  );
`;

// ── Initialisation ────────────────────────────────────────────────────
// Lazy on first use. Subsequent callers await the same promise so
// concurrent first-call requests don't race the connection setup.
//
// The plugin's `isConnection` check drifts from internal state on app
// reload (the JS side restarts but the plugin remembers the old
// connection). Don't trust it — always close any leftover connection
// first, then create fresh. Pattern lifted from NutriTrace's db-native
// after the same bug burned us there.
async function _closeAny() {
  await sqlite.checkConnectionsConsistency().catch(() => {});
  try { await sqlite.closeConnection(DB_NAME, true);  } catch {}
  try { await sqlite.closeConnection(DB_NAME, false); } catch {}
}

export async function getDb() {
  if (_db) return _db;
  if (_initPromise) return _initPromise;
  _initPromise = (async () => {
    if (!isNative) {
      throw new Error('db-native is only available in the Capacitor native shell');
    }
    await _closeAny();
    const conn = await sqlite.createConnection(DB_NAME, false, 'no-encryption', DB_VERSION, false);
    await conn.open();
    // What's kept is the server's address, never the app's own media path
    // (lib/server-media.js).
    scrubDatabaseValues(conn);
    await conn.execute(SCHEMA);
    _db = conn;
    return _db;
  })().catch(err => {
    // Reset so a retry from the catch path in main.js (or a later
    // explicit dbInit() call) doesn't get stuck on the failed promise.
    _initPromise = null;
    throw err;
  });
  return _initPromise;
}

/**
 * Boot hook. Called from main.js on native; no-op on web. Safe to call
 * multiple times; the underlying getDb() memoises.
 */
export async function dbInit() {
  if (!isNative) return;
  await getDb();
  await _migrateAiChatUpdatedAt();
  await _migrateShareColumns();
}

// Share fields came with note sharing; older installs add them here.
// Server-managed: filled by pulls, never pushed.
async function _migrateShareColumns() {
  try {
    const db = await getDb();
    const info = await db.query(`PRAGMA table_info(notes)`);
    const have = new Set((info?.values || []).map(c => c.name));
    if (!have.has('share_role')) await db.run(`ALTER TABLE notes ADD COLUMN share_role TEXT DEFAULT 'owner'`);
    if (!have.has('share_owner')) await db.run(`ALTER TABLE notes ADD COLUMN share_owner TEXT`);
    if (!have.has('share_count')) await db.run(`ALTER TABLE notes ADD COLUMN share_count INTEGER DEFAULT 0`);
    if (have.size && !have.has('in_tasks')) {
      await db.run(`ALTER TABLE notes ADD COLUMN in_tasks INTEGER NOT NULL DEFAULT 0`);
      await db.run(`UPDATE notes SET in_tasks = 1 WHERE kind = 'checklist' AND lower(trim(title)) = 'tasks'`);
    }
    // Read Only (TraceApps/notetrace#30). An app that synced before it had the
    // column holds 0 for every note, Read Only on the server or not: the pull
    // starts over to bring each note's down, and until it has (read_only_unknown)
    // pushes leave read_only out, or a tick here would turn it off there.
    if (have.size && !have.has('read_only')) {
      await db.run(`ALTER TABLE notes ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0`);
      await db.run(`DELETE FROM sync_meta WHERE key = 'last_pull_at'`, []);
      await dbSetMeta('read_only_unknown', '1');
    }
    const att = await db.query(`PRAGMA table_info(note_attachments)`);
    const attCols = new Set((att?.values || []).map(c => c.name));
    if (attCols.size && !attCols.has('duration_ms')) await db.run(`ALTER TABLE note_attachments ADD COLUMN duration_ms INTEGER`);
    if (attCols.size && !attCols.has('extracted_text')) await db.run(`ALTER TABLE note_attachments ADD COLUMN extracted_text TEXT`);
    if (attCols.size && !attCols.has('summary')) await db.run(`ALTER TABLE note_attachments ADD COLUMN summary TEXT`);
    if (attCols.size && !attCols.has('name')) await db.run(`ALTER TABLE note_attachments ADD COLUMN name TEXT`);
    if (attCols.size && !attCols.has('size_bytes')) await db.run(`ALTER TABLE note_attachments ADD COLUMN size_bytes INTEGER`);
    if (attCols.size && !attCols.has('preview_url')) await db.run(`ALTER TABLE note_attachments ADD COLUMN preview_url TEXT`);
    if (attCols.size && !attCols.has('drawing')) await db.run(`ALTER TABLE note_attachments ADD COLUMN drawing TEXT`);
    if (attCols.size && !attCols.has('waveform')) await db.run(`ALTER TABLE note_attachments ADD COLUMN waveform TEXT`);
    if (attCols.size && !attCols.has('segments')) await db.run(`ALTER TABLE note_attachments ADD COLUMN segments TEXT`);
    const itemInfo = await db.query(`PRAGMA table_info(checklist_items)`);
    const itemCols = new Set((itemInfo?.values || []).map(c => c.name));
    if (itemCols.size && !itemCols.has('due_date')) await db.run(`ALTER TABLE checklist_items ADD COLUMN due_date TEXT`);
    if (itemCols.size && !itemCols.has('due_repeat')) await db.run(`ALTER TABLE checklist_items ADD COLUMN due_repeat TEXT`);
    if (itemCols.size && !itemCols.has('checked_at')) await db.run(`ALTER TABLE checklist_items ADD COLUMN checked_at TEXT`);
    const labelInfo = await db.query(`PRAGMA table_info(labels)`);
    const labelCols = new Set((labelInfo?.values || []).map(c => c.name));
    if (labelCols.size && !labelCols.has('icon')) await db.run(`ALTER TABLE labels ADD COLUMN icon TEXT`);
    // The copy of each row the server has (dbBaseOf): what a push says it
    // changed is told from it. Rows from before have none, and go up whole.
    for (const t of Object.keys(SYNC_FIELDS)) {
      const cols = new Set(((await db.query(`PRAGMA table_info(${t})`))?.values || []).map(c => c.name));
      if (cols.size && !cols.has('server_base')) await db.run(`ALTER TABLE ${t} ADD COLUMN server_base TEXT`);
    }
    await _keepEditTimes(db);
  } catch { /* best-effort */ }
}

// When each field of a row the server has was changed here and not sent
// yet (edit_times), so a push says each field's own time: a title changed
// before a later change of the text keeps the time it was changed.
// Triggers keep it, so every write here counts; a pull's write (synced)
// doesn't. One statement per call (the Android plugin runs only the first
// of a script's lines).
async function _keepEditTimes(db) {
  await db.run(`CREATE TABLE IF NOT EXISTS edit_times (tbl TEXT NOT NULL, row_id INTEGER NOT NULL, field TEXT NOT NULL, at TEXT, PRIMARY KEY (tbl, row_id, field))`);
  // Only the ones missing (a new install, a field added since).
  const have = new Set(((await db.query(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name GLOB 'et_*'`, []))?.values || []).map(r => r.name));
  for (const [t, fields] of Object.entries(SYNC_FIELDS)) {
    const missing = fields.filter(f => !have.has(`et_${t}_${f}`));
    // A row changed here before the update and still waiting (no copy of
    // the server's kept: it goes up whole) keeps when that change was made
    // (_rest) at its next change, for every field with no time of its own.
    const rest = fields.length && !have.has(`et_${t}__rest`);
    if (!missing.length && !rest) continue;
    const cols = new Set(((await db.query(`PRAGMA table_info(${t})`))?.values || []).map(c => c.name));
    for (const f of missing.filter(x => cols.has(x))) {
      await db.run(`CREATE TRIGGER IF NOT EXISTS et_${t}_${f} AFTER UPDATE OF ${f} ON ${t} FOR EACH ROW WHEN OLD.${f} IS NOT NEW.${f} AND NEW.sync_status = 'pending' AND NEW.server_id IS NOT NULL BEGIN INSERT OR REPLACE INTO edit_times (tbl, row_id, field, at) VALUES ('${t}', NEW.id, '${f}', NEW.updated_at); END`);
    }
    if (rest && cols.has('server_base') && cols.has('updated_at')) {
      await db.run(`CREATE TRIGGER IF NOT EXISTS et_${t}__rest AFTER UPDATE OF updated_at ON ${t} FOR EACH ROW WHEN OLD.sync_status = 'pending' AND OLD.server_base IS NULL AND OLD.server_id IS NOT NULL AND OLD.updated_at IS NOT NULL AND NEW.updated_at IS NOT OLD.updated_at BEGIN INSERT OR IGNORE INTO edit_times (tbl, row_id, field, at) VALUES ('${t}', NEW.id, '_rest', OLD.updated_at); END`);
    }
  }
}

/** When each field of `table`'s rows was changed here and not sent yet:
 *  Map of row id to { field: time }. */
export async function dbEditTimes(table) {
  if (!isNative) return new Map();
  const db = await getDb();
  const out = new Map();
  for (const r of (await db.query(`SELECT row_id, field, at FROM edit_times WHERE tbl = ?`, [table]))?.values || []) {
    if (!out.has(r.row_id)) out.set(r.row_id, {});
    if (r.at) out.get(r.row_id)[r.field] = r.at;
  }
  return out;
}

// Some SQLite versions refuse non-constant DEFAULTs on ALTER ADD
// COLUMN (the Node.js binding in the Docker image crashed on
// DEFAULT (datetime('now'))). Use the same trigger pattern as the
// server — ALTER without default, backfill, then AFTER INSERT /
// AFTER UPDATE triggers populate updated_at automatically.
async function _migrateAiChatUpdatedAt() {
  try {
    const db = await getDb();
    const info = await db.query(`PRAGMA table_info(ai_chat_history)`);
    const has = (info?.values || []).some(c => c.name === 'updated_at');
    if (!has) {
      await db.run(`ALTER TABLE ai_chat_history ADD COLUMN updated_at TEXT`);
      await db.run(`UPDATE ai_chat_history SET updated_at = created_at WHERE updated_at IS NULL`);
    }
    await db.run(`
      CREATE TRIGGER IF NOT EXISTS trg_ai_chat_history_updated_at_ins
      AFTER INSERT ON ai_chat_history
      FOR EACH ROW WHEN NEW.updated_at IS NULL
      BEGIN
        UPDATE ai_chat_history SET updated_at = datetime('now') WHERE id = NEW.id;
      END;
    `);
    await db.run(`
      CREATE TRIGGER IF NOT EXISTS trg_ai_chat_history_updated_at_upd
      AFTER UPDATE ON ai_chat_history
      FOR EACH ROW WHEN NEW.updated_at IS OLD.updated_at
      BEGIN
        UPDATE ai_chat_history SET updated_at = datetime('now') WHERE id = NEW.id;
      END;
    `);
  } catch { /* best-effort */ }
}

// ── Settings sync helpers ─────────────────────────────────────────────
// These existed as no-ops in the Phase A stub — we kept their shape so
// the JS layer (stores/settings.js) can call them without branching on
// `isNative`. Now they actually persist to the local user_settings
// table when running native.

// A setting's value as the server keeps it (JSON), so a list or an object
// (note templates, note order) goes up as itself: String() made it
// "[object Object]" or "3,1,2".
export function settingText(value) {
  if (value == null) return null;
  return JSON.stringify(value);
}

// Returns when the change was made (to the millisecond): a direct push
// marks it sent only if it is still that change (dbMarkSettingsSynced).
export async function dbUpsertSetting(key, value) {
  if (!isNative) return null;
  const db = await getDb();
  const v = settingText(value);
  const updatedAt = new Date().toISOString();
  await db.run(
    `INSERT INTO user_settings (user_id, key, value, updated_at, sync_status)
     VALUES (?, ?, ?, ?, 'pending')
     ON CONFLICT(user_id, key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at,
       sync_status = 'pending'`,
    [LOCAL_USER_ID, key, v, updatedAt]
  );
  return updatedAt;
}

/** When the phone's copy of a setting last changed, if it holds `value`
 *  (the change a direct push sends), or null. */
export async function dbGetSettingUpdatedAt(key, value) {
  if (!isNative) return null;
  const db = await getDb();
  const r = await db.query(`SELECT value, updated_at FROM user_settings WHERE user_id = ? AND key = ?`, [LOCAL_USER_ID, key]);
  const row = r?.values?.[0];
  if (!row) return null;
  if (value !== undefined && row.value !== settingText(value)) return null;
  return row.updated_at ?? null;
}

// The server's value of a setting, written into the phone's copy as sent
// (stores/settings.js, settings coming down). A setting changed here and
// not sent yet is the newer one: it stays, and goes up with the next push.
// One statement, so a change made meanwhile is never written over.
export async function dbMirrorSetting(key, value) {
  if (!isNative) return;
  const db = await getDb();
  const v = settingText(value);
  await db.run(
    `INSERT INTO user_settings (user_id, key, value, updated_at, sync_status)
     VALUES (?, ?, ?, ?, 'synced')
     ON CONFLICT(user_id, key) DO UPDATE SET
       value = excluded.value, updated_at = excluded.updated_at, sync_status = 'synced'
     WHERE user_settings.sync_status != 'pending'`,
    [LOCAL_USER_ID, key, v, new Date().toISOString()]
  );
}

/**
 * Mark settings as synced AFTER a successful push, gated on updated_at
 * matching the snapshot. Closes a mid-flight write race: if the user
 * edited the same setting between the push snapshot and the push
 * response, the row's updated_at moved forward and the WHERE clause
 * won't match — the row stays pending and the next sync re-pushes the
 * fresh value. See NT commit b364c24 for the full race description.
 *
 * `rows` is an array of `{key, updated_at}` taken from the push snapshot.
 */
export async function dbMarkSettingsSynced(rows) {
  if (!isNative || !rows || rows.length === 0) return;
  const db = await getDb();
  for (const r of rows) {
    await db.run(
      `UPDATE user_settings SET sync_status = 'synced'
       WHERE user_id = ? AND key = ? AND updated_at = ?`,
      [LOCAL_USER_ID, r.key, r.updated_at]
    );
  }
}

export async function dbGetAllSettings() {
  if (!isNative) return {};
  const db = await getDb();
  const res = await db.query(
    `SELECT key, value FROM user_settings WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  const out = {};
  for (const row of res?.values || []) out[row.key] = row.value;
  return out;
}

export async function dbGetPendingSettings() {
  if (!isNative) return [];
  const db = await getDb();
  const res = await db.query(
    `SELECT key, value FROM user_settings
      WHERE user_id = ? AND deleted_at IS NULL AND sync_status = 'pending'`,
    [LOCAL_USER_ID]
  );
  return res?.values || [];
}

// ── sync_meta helpers ─────────────────────────────────────────────────
// Used by platform.js (image_map cache) and the sync engine (last_pull
// timestamp). String-only — JSON callers stringify/parse themselves.

export async function dbGetMeta(key) {
  if (!isNative) return null;
  const db = await getDb();
  const res = await db.query(`SELECT value FROM sync_meta WHERE key = ?`, [key]);
  return res?.values?.[0]?.value ?? null;
}

export async function dbSetMeta(key, value) {
  if (!isNative) return;
  const db = await getDb();
  await db.run(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value == null ? null : String(value)]
  );
}

// ── Sync helpers ──────────────────────────────────────────────────────
// Used by src/lib/sync.js to drive differential push/pull against
// /api/sync/{push,pull}. Each syncable table contributes pending rows;
// pulled rows are upserted by server_id with FK translation via the
// local server_id index on parent tables.

// Tables sync.js pushes. Keep in dependency order so server-side FK
// translation has parent ids minted by the time children push.
const SYNC_TABLES = ['notes', 'labels', 'checklist_items', 'note_attachments', 'note_labels', 'ai_chat_history'];

// FK columns on synced child tables, and the parent table each points at.
// Local rows hold local ids; sync.js translates them to server ids on push
// and dbApplyPull translates server ids back to local ids on pull.
export const SYNC_PARENTS = {
  checklist_items: { note_id: 'notes' },
  note_attachments: { note_id: 'notes' },
  note_labels: { note_id: 'notes', label_id: 'labels' },
};

// Natural keys used to match a pulled row to a local row that hasn't
// received its server_id yet (created here, not pushed before the pull).
const SYNC_UNIQUE_KEYS = {
  checklist_items: ['uuid'],
  note_attachments: ['uuid'],
  note_labels: ['note_id', 'label_id'],
};

/** All rows with sync_status='pending' grouped by table. */
export async function dbGetPendingChanges() {
  if (!isNative) return {};
  const db = await getDb();
  const out = {};
  for (const table of SYNC_TABLES) {
    const r = await db.query(
      `SELECT * FROM ${table} WHERE user_id = ? AND sync_status = 'pending'`,
      [LOCAL_USER_ID]
    );
    out[table] = r?.values || [];
  }
  return out;
}

/** Settings rows with sync_status='pending'. Separate because the sync
 *  endpoint takes a `settings` array, not a generic table. */
export async function dbGetPendingSettingsForPush() {
  if (!isNative) return [];
  const db = await getDb();
  const r = await db.query(
    `SELECT key, value, updated_at FROM user_settings
      WHERE user_id = ? AND deleted_at IS NULL AND sync_status = 'pending'`,
    [LOCAL_USER_ID]
  );
  return r?.values || [];
}

/**
 * Stamp the server_id on a freshly-pushed row and mark it synced.
 * Gated on updated_at matching the push snapshot so mid-flight edits
 * stay pending and get re-pushed next sync. See dbMarkSettingsSynced
 * for the full race description. If snapshotUpdatedAt is null (caller
 * didn't capture one), falls back to the old behaviour of stamping
 * unconditionally — but that path is unsafe and should be removed once
 * every caller is updated to pass the snapshot.
 */
export async function dbSetServerId(table, clientId, serverId, snapshotUpdatedAt = null, base = null) {
  if (!isNative || !table || !clientId) return;
  const db = await getDb();
  if (snapshotUpdatedAt) {
    // What it changed went up with it (not when it changed again meanwhile).
    await db.run(`DELETE FROM edit_times WHERE tbl = ? AND row_id = ? AND (SELECT updated_at FROM ${table} WHERE id = ?) IS ?`, [table, clientId, clientId, snapshotUpdatedAt]);
    // `base`: the row as it went up (dbBaseOf), now the server's copy.
    await db.run(`UPDATE ${table} SET server_id = ?, sync_status = 'synced' WHERE id = ? AND updated_at = ?`, [serverId, clientId, snapshotUpdatedAt]);
    // `base`: the row as it went up (dbBaseOf), now the server's copy, also
    // when it changed here meanwhile (that change is told apart from it).
    if (base != null && SYNC_FIELDS[table]) await db.run(`UPDATE ${table} SET server_base = ? WHERE id = ?`, [base, clientId]);
    // If the row was edited mid-flight, the WHERE didn't match. Still stamp
    // the server_id (caller needs it for future PATCH/PUT routing), but
    // leave sync_status='pending' so the next push picks up the fresh value.
    await db.run(
      `UPDATE ${table} SET server_id = ? WHERE id = ? AND server_id IS NULL`,
      [serverId, clientId]
    );
  } else {
    await db.run(
      `UPDATE ${table} SET server_id = ?, sync_status = 'synced' WHERE id = ?`,
      [serverId, clientId]
    );
  }
}

/**
 * Every pulled note's read_only, also onto notes waiting to go up (which a
 * pull otherwise leaves as they are): the first full pull after this app
 * gained Read Only (see _migrateShareColumns).
 */
export async function dbSetReadOnlyFromPull(payload) {
  if (!isNative) return;
  const db = await getDb();
  for (const row of payload?.tables?.notes || []) {
    if (row && 'read_only' in row && row.id != null) {
      await db.run(`UPDATE notes SET read_only = ? WHERE server_id = ?`, [row.read_only ? 1 : 0, row.id]);
    }
  }
}

/** Apply pulled rows from /api/sync/pull. For each table, upsert by
 *  server_id. Parent-table FK columns are translated from server ids to local ids via the per-table
 *  server_id index.
 */
// `settings` collects the settings written ({ key, value }, or { key, reset }
// for one reset on the server), for the open setting stores (lib/sync.js);
// `keepSetting(key)` is true for one changed on screen since the pull began.
export async function dbApplyPull(payload, { live = () => true, settings = null, keepSetting = () => false } = {}) {
  // live(): false once the copy is changing hands (another account signing
  // in, lib/local-account.js): nothing more of this pull is written.
  if (!isNative || !payload?.tables) return true;
  const db = await getDb();
  const install = await dbInstallId();
  // FK column -> candidate parent tables, used to translate server ids
  // to local ids.
  const parents = { note_id: ['notes'], label_id: ['labels'] };

  // Build a per-table { server_id → local_id } map by scanning the
  // local server_id column once. Re-scanned per pull so it picks up
  // ids minted by parent-table upserts earlier in the same pull.
  async function mapFor(table) {
    const r = await db.query(`SELECT id, server_id FROM ${table} WHERE server_id IS NOT NULL`, []);
    const m = new Map();
    for (const row of r?.values || []) m.set(row.server_id, row.id);
    return m;
  }

  async function translateFK(value, candidates) {
    if (value == null) return null;
    for (const t of candidates) {
      const m = await mapFor(t);
      if (m.has(value)) return m.get(value);
    }
    return null;
  }

  for (const [table, rows] of Object.entries(payload.tables)) {
    if (!Array.isArray(rows)) continue;
    if (table === 'settings') continue;

    for (const row of rows) {
      if (!live()) return false;
      let existing = (await db.query(
        `SELECT id, sync_status, created_at FROM ${table} WHERE server_id = ? LIMIT 1`,
        [row.id]
      ))?.values?.[0];

      // One this phone made, whose push went in but whose answer was lost
      // on the way back (it carries this install's key for that row): the
      // same row, not a second one.
      const made = typeof row.client_key === 'string' ? row.client_key : null;
      if (!existing && made && install && made.startsWith(`${install}:${table}:`)) {
        const localId = Number(made.slice(`${install}:${table}:`.length).split('@')[0]);
        const mine = Number.isFinite(localId) ? (await db.query(
          `SELECT * FROM ${table} WHERE id = ? AND server_id IS NULL LIMIT 1`, [localId]
        ))?.values?.[0] : undefined;
        // The same row only if the key is the one it would be sent with now.
        if (mine && createKeyOf(install, table, mine) === made) {
          existing = mine;
          await db.run(`UPDATE ${table} SET server_id = ? WHERE id = ?`, [row.id, existing.id]);
        }
      }

      // Translate FK columns from server ids to local ids.
      const translated = { ...row };
      delete translated.client_key;
      let unresolved = false;
      for (const [fk, candidates] of Object.entries(parents)) {
        if (fk in translated && translated[fk] != null) {
          translated[fk] = await translateFK(translated[fk], candidates);
          if (translated[fk] == null && SYNC_PARENTS[table]?.[fk]) unresolved = true;
        }
      }
      // A child whose parent isn't here (e.g. a tombstoned note that was
      // never pulled) has nothing to attach to.
      if (unresolved) continue;

      // Not known by server_id: match a local row created on this device
      // that shares the natural key, and adopt the server id.
      if (!existing && SYNC_UNIQUE_KEYS[table]) {
        const keys = SYNC_UNIQUE_KEYS[table];
        existing = (await db.query(
          `SELECT id, sync_status, created_at FROM ${table} WHERE ${keys.map(k => `${k} = ?`).join(' AND ')} LIMIT 1`,
          keys.map(k => translated[k])
        ))?.values?.[0];
        if (existing) await db.run(`UPDATE ${table} SET server_id = ? WHERE id = ?`, [row.id, existing.id]);
      }

      // Local pending edits shouldn't be overwritten by the server's
      // pre-edit snapshot for user-editable columns. STRUCTURAL FK
      // columns are managed by explicit attach/detach flows, not
      // free-text editing, so those still apply from the pull even when
      // the row is pending.
      if (existing && existing.sync_status === 'pending') {
        const fkKeys = Object.keys(parents).filter(k => k in translated);
        if (fkKeys.length) {
          const setClause = fkKeys.map(k => `${k} = ?`).join(', ');
          const setValues = fkKeys.map(k => translated[k]);
          await db.run(
            `UPDATE ${table} SET ${setClause} WHERE id = ?`,
            [...setValues, existing.id]
          );
        }
        continue;
      }

      // The copy the server has, to tell what this phone changes since.
      if (SYNC_FIELDS[table]) translated.server_base = dbBaseOf(table, translated);
      // Build column list dynamically from the row's keys (minus `id`).
      const cols = Object.keys(translated).filter(k => k !== 'id');
      const values = cols.map(k => {
        const v = translated[k];
        if (v == null) return null;
        if (typeof v === 'object') return JSON.stringify(v);
        return v;
      });

      if (!live()) return false;
      if (existing) {
        // When a row here was made stays as it is: for a row this phone
        // made, the server's is when it got there. It's part of the key the
        // row is sent with (createKeyOf), which must never change, or the
        // same row sent again makes a second one.
        const keep = c => c === 'created_at' && existing.created_at != null;
        const set = cols.map(c => (keep(c) ? null : `${c} = ?`)).filter(Boolean).join(', ');
        await db.run(
          `UPDATE ${table} SET ${set}, sync_status = 'synced' WHERE id = ?`,
          [...values.filter((v, i) => !keep(cols[i])), existing.id]
        );
      } else {
        await db.run(
          `INSERT INTO ${table} (server_id, user_id, ${cols.join(', ')}, sync_status)
           VALUES (?, ?, ${cols.map(() => '?').join(', ')}, 'synced')`,
          [row.id, LOCAL_USER_ID, ...values]
        );
      }
    }
  }

  // Trace chat deleted on the server (Clear Chat, the trim to the newest
  // messages): the pull lists every message the account has now, and this
  // copy keeps only those, so cleared chat doesn't stay here or go back up
  // later (Connect with Upload sends every row). Also when it's waiting to
  // go up (Push All marks every row): Trace writes chat on the server,
  // never here, so a message with a server id is the server's. One not
  // sent yet has no server id and stays. Not right after a backup of this
  // account was restored: what it put back that the server no longer has
  // goes up again (reconcile_missing, lib/sync.js), chat included.
  if (!live()) return false;
  if (Array.isArray(payload.chat_ids) && (await dbGetMeta('reconcile_missing')) !== '1') {
    const there = new Set(payload.chat_ids);
    const here = (await db.query(`SELECT id, server_id FROM ai_chat_history WHERE server_id IS NOT NULL`, []))?.values || [];
    for (const r of here) {
      if (!live()) return false;
      if (!there.has(r.server_id)) await db.run(`DELETE FROM ai_chat_history WHERE id = ?`, [r.id]);
    }
  }

  // Shared notes this account can no longer see (removed, left, or the
  // owner trashed or deleted them): drop the local copy and its rows.
  if (!live()) return false;
  if (Array.isArray(payload.revoked_notes)) {
    for (const serverId of payload.revoked_notes) {
      const local = (await db.query(`SELECT id FROM notes WHERE server_id = ?`, [serverId]))?.values?.[0];
      if (!local) continue;
      await db.run(`DELETE FROM checklist_items WHERE note_id = ?`, [local.id]);
      await db.run(`DELETE FROM note_attachments WHERE note_id = ?`, [local.id]);
      await db.run(`DELETE FROM note_labels WHERE note_id = ?`, [local.id]);
      await db.run(`DELETE FROM note_versions WHERE note_id = ?`, [local.id]);
      await db.run(`DELETE FROM notes WHERE id = ?`, [local.id]);
    }
  }

  // Settings: write each key into the local user_settings table as
  // 'synced' so the user can see the pulled value without it bouncing
  // back into the next push. Skip keys the user has a local pending
  // edit for — the pull would otherwise clobber the fresh value with
  // the server's pre-edit copy, same shape as the per-table guard above.
  if (!live()) return false;
  if (Array.isArray(payload.tables.settings)) {
    for (const s of payload.tables.settings) {
      if (!live()) return false;
      const localRow = (await db.query(
        `SELECT sync_status FROM user_settings WHERE user_id = ? AND key = ? LIMIT 1`,
        [LOCAL_USER_ID, s.key]
      ))?.values?.[0];
      if (localRow?.sync_status === 'pending') continue;

      // Reset on another device (Clear All Settings): back to its default
      // here too, on screen also when the phone's copy has no row for it
      // (a copy made again after another account's sign-in). One changed
      // on screen since the pull began is newer: left as it is, its change
      // on its way up.
      if (s.deleted_at) {
        if (keepSetting(s.key)) continue;
        if (localRow) await db.run(`DELETE FROM user_settings WHERE user_id = ? AND key = ?`, [LOCAL_USER_ID, s.key]);
        settings?.push({ key: s.key, reset: true });
        continue;
      }
      const v = typeof s.value === 'string' ? s.value : (s.value == null ? null : JSON.stringify(s.value));
      await db.run(
        `INSERT INTO user_settings (user_id, key, value, updated_at, sync_status)
         VALUES (?, ?, ?, ?, 'synced')
         ON CONFLICT(user_id, key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at,
           sync_status = 'synced'`,
        [LOCAL_USER_ID, s.key, v, s.updated_at || new Date().toISOString()]
      );
      settings?.push({ key: s.key, value: v });
    }
  }
  return true;
}

/**
 * Bulk-mark rows in a table 'synced' after a successful push. Gated on
 * updated_at matching the snapshot. `rows` is an array of `{id,
 * updated_at}` taken from the push snapshot. See dbMarkSettingsSynced
 * for the full race description.
 */
export async function dbMarkTableSynced(table, rows) {
  if (!isNative || !rows || !rows.length) return;
  const db = await getDb();
  for (const r of rows) {
    // What it changed went up with it (not when it changed again meanwhile).
    await db.run(`DELETE FROM edit_times WHERE tbl = ? AND row_id = ? AND (SELECT updated_at FROM ${table} WHERE id = ?) IS ?`, [table, r.id, r.id, r.updated_at]);
    await db.run(
      `UPDATE ${table} SET sync_status = 'synced' WHERE id = ? AND updated_at = ?`,
      [r.id, r.updated_at]
    );
    // `base`: the row as it went up (dbBaseOf), now the server's copy, also
    // when it changed here meanwhile (that change is told apart from it).
    if (r.base != null && SYNC_FIELDS[table]) await db.run(`UPDATE ${table} SET server_base = ? WHERE id = ?`, [r.base, r.id]);
  }
}

/** A row's synced fields as the server has them (lib/field-sync.js
 *  rowBase), kept in server_base: a push says which of them changed since. */
export function dbBaseOf(table, row) {
  return SYNC_FIELDS[table] ? rowBase(SYNC_FIELDS[table], row, SYNC_JSON[table]) : null;
}

/**
 * Rows this phone had from the server before it kept server_base, and
 * hasn't changed since (synced): as they are here is the server's copy, so
 * it's kept as one, a few hundred at a time after each pull. Their next
 * edit then says what it changed instead of going up whole. Returns how
 * many it kept.
 */
export async function dbFillServerBases({ live = () => true, limit = 300 } = {}) {
  // Done once a pass finds none: rows that come later get theirs as they
  // come down or go up.
  if ((await dbGetMeta('server_bases_done')) === '1') return 0;
  const db = await getDb();
  let n = 0;
  for (const table of Object.keys(SYNC_FIELDS)) {
    if (n >= limit || !live()) break;
    const rows = (await db.query(
      `SELECT * FROM ${table} WHERE server_id IS NOT NULL AND server_base IS NULL AND sync_status = 'synced' LIMIT ?`, [limit - n]))?.values || [];
    for (const r of rows) {
      if (!live()) return n;
      // Only if it's still as read (not changed here meanwhile).
      await db.run(`UPDATE ${table} SET server_base = ? WHERE id = ? AND server_base IS NULL AND sync_status = 'synced' AND updated_at IS ?`,
        [dbBaseOf(table, r), r.id, r.updated_at ?? null]);
      n++;
    }
  }
  if (!n && live()) await dbSetMeta('server_bases_done', '1');
  return n;
}

// ── Whose copy (lib/local-account.js) ────────────────────────────────────

/** Changes made here that haven't reached the server: rows waiting to go
 *  up, and (unless `settings` is false) settings. */
export async function dbCountUnsynced({ settings = true } = {}) {
  if (!isNative) return 0;
  const db = await getDb();
  let total = 0;
  for (const t of [...SYNC_TABLES, ...(settings ? ['user_settings'] : [])]) {
    total += Number((await db.query(`SELECT COUNT(*) AS n FROM ${t} WHERE sync_status = 'pending'`, []))?.values?.[0]?.n || 0);
  }
  return total;
}

// Every account row the phone mirrors, its local restore points, and the
// pull cursor: gone, so the next sync fills the copy from the account now
// signed in. The install id and one-time markers in sync_meta stay.
const _ACCOUNT_TABLES = [...SYNC_TABLES, 'note_versions', 'user_settings', 'sync_log'];
export async function dbClearUserData() {
  if (!isNative) return;
  const db = await getDb();
  // One statement per call: the Android plugin runs only the first
  // statement of each line it splits a script into, so a script of
  // deletes would leave most tables as they were.
  for (const t of _ACCOUNT_TABLES) await db.run(`DELETE FROM ${t}`, []);
  await db.run(`DELETE FROM edit_times`, []);
  await db.run(`DELETE FROM sync_meta WHERE key = 'server_bases_done'`, []);
  await db.run(`DELETE FROM sync_meta WHERE key = 'last_pull_at'`, []);
  await db.run(`DELETE FROM sync_meta WHERE key = 'history_upload_through'`, []);
  // Read back: a copy that still holds anything is never shown as cleared
  // (lib/local-account.js shows the error screen instead).
  for (const t of _ACCOUNT_TABLES) {
    const left = Number((await db.query(`SELECT COUNT(*) AS n FROM ${t}`, []))?.values?.[0]?.n || 0);
    if (left) throw new Error(`could not clear ${t}`);
  }
  if ((await db.query(`SELECT 1 FROM sync_meta WHERE key = 'last_pull_at'`, []))?.values?.length) throw new Error('could not clear the pull cursor');
}

/** Every note here now is history, not written now: those of them that go
 *  up as new go marked `history_upload` (lib/sync.js pushChanges), so the
 *  server sends no note.created for them and no reminder of theirs already
 *  due again. Notes made later have higher ids (AUTOINCREMENT), so they
 *  send as usual. Upload (lib/migrate.js) and a backup restored into a
 *  connected app (lib/local-account.js afterRestore, dbKeepForNewServer)
 *  note it before any of the notes can go up. */
export async function dbMarkHistoryUpload() {
  if (!isNative) return;
  const db = await getDb();
  const top = await db.query(`SELECT MAX(id) AS n FROM notes`, []);
  await dbSetMeta('history_upload_through', String(Number(top?.values?.[0]?.n) || 0));
}

/** The pull starts over (back to the account the data came from: what
 *  changed there meanwhile comes down; lib/local-account.js). */
export async function dbResetPullCursor() {
  if (!isNative) return;
  const db = await getDb();
  await db.run(`DELETE FROM sync_meta WHERE key = 'last_pull_at'`, []);
}

/** Connecting to a server from Settings with the phone's rows going up
 *  (lib/local-account.js claimForServer): every row goes up as new, since
 *  ids from a server it synced with before mean nothing there (a pulled
 *  row with the same number would land on it), rows deleted here go, and
 *  the pull starts over. */
export async function dbKeepForNewServer() {
  if (!isNative) return;
  const db = await getDb();
  // The notes here are history, not written now (a backup restored into
  // the connected app, lib/local-account.js afterRestore, or an Upload):
  // noted before they're queued, so no push sends them unmarked.
  await dbMarkHistoryUpload();
  // One statement per call (see dbClearUserData).
  for (const t of SYNC_TABLES) {
    if (t !== 'ai_chat_history') await db.run(`DELETE FROM ${t} WHERE deleted_at IS NOT NULL`, []);
    await db.run(`UPDATE ${t} SET server_id = NULL${SYNC_FIELDS[t] ? ', server_base = NULL' : ''}, sync_status = 'pending'`, []);
  }
  // Items and pictures keep their uuid: on a server that already has it
  // for this account it's the same item, and one that is another account's
  // is answered `uuid_taken` and gets a uuid of its own then (dbNewUuid).
  await db.run(`UPDATE user_settings SET sync_status = 'pending'`, []);
  await db.run(`DELETE FROM edit_times`, []);
  await db.run(`DELETE FROM sync_meta WHERE key = 'last_pull_at'`, []);
}

// A uuid derived from another and an account: always the same pair, the same result.
function _uuidFor(uuid, account) {
  const base = String(uuid || '').replace(/~[0-9a-f]{8}$/, '');
  if (!account) return base;
  let h = 0x811c9dc5;
  for (const ch of `${account}|${base}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${base}~${h.toString(16).padStart(8, '0')}`;
}

/** Rows the server answered `deleted` ([table, local id, reason, the
 *  updated_at it went up with] tuples): removed here, a note with
 *  everything hanging off it. A row changed again since it went up stays
 *  (its next push decides). Returns the notes ({ id, title }) whose edits
 *  went because what they changed was deleted elsewhere, to say so; a
 *  tombstone, or a share taken away, isn't an edit lost. */
export async function dbDropRows(drops) {
  if (!isNative || !drops?.length) return [];
  const db = await getDb();
  const lost = new Map();
  const one = async (sql, args) => (await db.query(sql, args))?.values?.[0];
  for (const [table, id, reason = 'deleted', sentAt = null] of drops) {
    if (!SYNC_TABLES.includes(table)) continue;
    const row = await one(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (!row) continue;
    if (sentAt != null && row.updated_at !== sentAt) continue;
    const noteId = table === 'notes' ? id : row.note_id;
    if (reason === 'deleted' && row.deleted_at == null && noteId != null && !lost.has(noteId)) {
      const note = await one(`SELECT title FROM notes WHERE id = ?`, [noteId]);
      if (note) lost.set(noteId, { id: noteId, title: note.title });
    }
    if (table === 'notes') {
      for (const c of ['checklist_items', 'note_attachments', 'note_labels', 'note_versions']) await db.run(`DELETE FROM ${c} WHERE note_id = ?`, [id]);
      await db.run(`DELETE FROM notes WHERE id = ?`, [id]);
    } else {
      await db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
    }
  }
  return [...lost.values()];
}

/** Waiting items, pictures and labels of notes this phone has as deleted
 *  ([table, local id] pairs). */
export async function dbOrphansOfDeletedNotes() {
  if (!isNative) return [];
  const db = await getDb();
  const out = [];
  for (const t of ['checklist_items', 'note_attachments', 'note_labels']) {
    const r = await db.query(`SELECT c.id FROM ${t} c JOIN notes n ON n.id = c.note_id WHERE c.sync_status = 'pending' AND n.deleted_at IS NOT NULL AND n.sync_status = 'synced'`, []);
    for (const row of r?.values || []) out.push([t, row.id]);
  }
  return out;
}

/** A row's parent is gone from the server: the parent goes up again (as
 *  new, once), so the row has something to belong to. */
export async function dbParentGoneOnServer(table, id, fk, answered = null) {
  if (!isNative) return;
  const parentTable = SYNC_PARENTS[table]?.[fk];
  if (!parentTable) return;
  const db = await getDb();
  const parent = (await db.query(`SELECT ${fk} AS p FROM ${table} WHERE id = ?`, [id]))?.values?.[0]?.p;
  // A parent this same push answered has its id now: the row goes with it next time.
  if (parent == null || answered?.has(`${parentTable}:${parent}`)) return;
  await db.run(`UPDATE ${parentTable} SET server_id = NULL, server_base = NULL, sync_status = 'pending' WHERE id = ?`, [parent]);
  await db.run(`DELETE FROM edit_times WHERE tbl = ? AND row_id = ?`, [parentTable, parent]);
}

/** The row's uuid is another account's on the server: one of its own,
 *  derived from it and this account, so the same copy gets the same one
 *  every time (a second restore finds the first instead of a twin). */
export async function dbNewUuid(table, id, account = '') {
  if (!isNative || !['checklist_items', 'note_attachments'].includes(table)) return;
  const db = await getDb();
  const row = (await db.query(`SELECT uuid FROM ${table} WHERE id = ?`, [id]))?.values?.[0];
  if (!row) return;
  const next = _uuidFor(row.uuid, account || 'copy');
  if (next === row.uuid) return;
  await db.run(`UPDATE ${table} SET uuid = ?, sync_status = 'pending' WHERE id = ?`, [next, id]);
}

/** After a pull from the start: rows this account owns here with a server
 *  id the server didn't send go up again as new (its create key keeps that
 *  to once). A note shared with this account is someone else's: left out. */
export async function dbServerIdsMissingFromPull(payload) {
  if (!isNative || !payload?.tables) return;
  const db = await getDb();
  for (const t of SYNC_TABLES) {
    const sent = new Set((payload.tables[t] || []).map(r => r.id));
    const ownOnly = t === 'notes' ? ` AND (share_role IS NULL OR share_role = 'owner')`
      : (t === 'checklist_items' || t === 'note_attachments') ? ` AND note_id IN (SELECT id FROM notes WHERE share_role IS NULL OR share_role = 'owner')` : '';
    const rows = (await db.query(`SELECT id, server_id FROM ${t} WHERE server_id IS NOT NULL${ownOnly}`, []))?.values || [];
    for (const r of rows) {
      if (!sent.has(r.server_id)) {
        await db.run(`UPDATE ${t} SET server_id = NULL${SYNC_FIELDS[t] ? ', server_base = NULL' : ''}, sync_status = 'pending' WHERE id = ?`, [r.id]);
        await db.run(`DELETE FROM edit_times WHERE tbl = ? AND row_id = ?`, [t, r.id]);
      }
    }
  }
}

/** Notes shared with the account a backup came from: someone else's notes,
 *  left out when that backup is restored into another account. */
export async function dbDropSharedIn() {
  if (!isNative) return;
  const db = await getDb();
  const ids = ((await db.query(`SELECT id FROM notes WHERE share_role IN ('view', 'edit')`, []))?.values || []).map(r => r.id);
  for (const id of ids) {
    for (const c of ['checklist_items', 'note_attachments', 'note_labels', 'note_versions']) await db.run(`DELETE FROM ${c} WHERE note_id = ?`, [id]);
    await db.run(`DELETE FROM notes WHERE id = ?`, [id]);
  }
}

/** This install's id: with a row's own id and when it was made, the key
 *  the server knows a create by, so one sent twice is made once
 *  (server/lib/create-keys.js).
 *
 *  The id is kept in this database, which Android backs up and puts back
 *  on a new phone (or a second one), and also outside it, in a marker that
 *  backups leave out (InstallMarkerPlugin). When the two differ, or the
 *  marker is missing, this database came from elsewhere (or from before
 *  the marker existed): this install takes a new id, so two phones never
 *  send the same key for different rows. A new id is always safe; the cost
 *  is that a create sent just before, whose answer never came, can be made
 *  a second time, once. */
let _installId = null;
let _installIdPromise = null;
let _markerPlugin = null;
async function _installMarker() {
  try {
    if (!_markerPlugin) { const { registerPlugin } = await import('@capacitor/core'); _markerPlugin = registerPlugin('InstallMarker'); }
    const got = await _markerPlugin.get();
    return { kept: got?.value ?? null, set: value => _markerPlugin.set({ value }) };
  } catch { return null; } // a shell without the plugin: the database's id stands
}
export function dbInstallId() {
  if (_installId) return Promise.resolve(_installId);
  if (!isNative) return Promise.resolve(null);
  _installIdPromise ||= (async () => {
    const db = await getDb();
    let id = (await db.query(`SELECT value FROM sync_meta WHERE key = 'install_id'`, []))?.values?.[0]?.value || null;
    const marker = await _installMarker();
    if (!id || (marker && marker.kept !== id)) {
      id = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')}`;
      await db.run(`INSERT INTO sync_meta (key, value) VALUES ('install_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [id]);
      // A marker that can't be written leaves the database's id standing:
      // sync goes on, and the next start tries the marker again.
      if (marker) { try { await marker.set(id); } catch { /* kept next time */ } }
    }
    _installId = id;
    return id;
  })().finally(() => { _installIdPromise = null; });
  return _installIdPromise;
}

/** The key a row this install made is sent with: the install, the table,
 *  the row's own id, and when it was made (a second guard, should two
 *  copies of one database ever share an install id). */
export function createKeyOf(install, table, row) {
  if (!install || row?.id == null) return undefined;
  return `${install}:${table}:${row.id}${row.created_at ? `@${row.created_at}` : ''}`;
}
