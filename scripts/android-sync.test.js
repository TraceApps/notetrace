/**
 * Android sync, end to end: the app's own code (db-native.js, sync.js,
 * notes-native.js, stores/auth.js, local-account.js) running as a phone in
 * Node (scripts/fixtures/android-sync) against real servers (server/index.js
 * on scratch databases). Each case was a way a phone mixed up or doubled
 * data:
 *   - signing in to another account showed the previous account's notes,
 *     sent its unsynced changes into the new account, and never downloaded
 *     the new account's own older notes (the pull went on from the previous
 *     account's cursor);
 *   - two syncs at once (the app starts several) stored every note twice
 *     and sent a note made offline twice;
 *   - a create whose answer was lost was made a second time.
 */
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import { mkdtempSync, rmSync, copyFileSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = new URL('./fixtures/android-sync/', import.meta.url);
const PW = 'Str0ng-Pass-77!x';
let ready = false;
try {
  createRequire(new URL('../server/package.json', import.meta.url))('better-sqlite3');
  await import('svelte/store');
  ready = true;
} catch { /* better-sqlite3 or the app's packages missing: the cases skip */ }
const skip = t => { if (!ready) { t.skip('better-sqlite3 or the app packages are missing'); return true; } return false; };

const dir = ready ? mkdtempSync(join(tmpdir(), 'note-android-')) : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(res => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

// A scratch server with alice (admin), bob and carol.
const servers = [];
async function startServer(name, extraEnv = {}) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['index.js'], {
    cwd: join(root, 'server'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), DB_PATH: join(dir, `${name}.db`), UPLOADS_PATH: join(dir, `${name}-uploads`), JWT_SECRET: `android-sync-${name}-0123456789abcdef`, INSECURE_COOKIES: '1', NODE_ENV: 'test', ...extraEnv },
  });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(base + '/api/auth/status')).ok) break; } catch {}
    await sleep(250);
  }
  const srv = { name, base, proc, tokens: {} };
  servers.push(srv);
  const reg = (u, tok) => fetch(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify({ username: u, password: PW }) });
  // Sessions made as the server makes them (middleware/auth.js signToken):
  // signing in is rate limited.
  const jwt = createRequire(new URL('../server/package.json', import.meta.url))('jsonwebtoken');
  const secret = `android-sync-${name}-0123456789abcdef`;
  const first = await (await reg('alice')).json();
  srv.tokens.alice = jwt.sign({ id: first.user.id, username: 'alice', role: 'admin', csrf: 'test' }, secret, { expiresIn: '1h' });
  // The phone gets sessions of its own for each run: Sign Out ends the one it
  // used on the server, as it does for a real phone, and the web's stay good.
  srv.people = { alice: { id: first.user.id, role: 'admin' } };
  srv.phoneTokens = () => Object.fromEntries(Object.entries(srv.people).map(([u, who]) => [u, jwt.sign({ id: who.id, username: u, role: who.role, csrf: 'test', jti: randomUUID() }, secret, { expiresIn: '1h' })]));
  for (const u of ['bob', 'carol']) {
    const made = await (await reg(u, srv.tokens.alice)).json();
    srv.tokens[u] = jwt.sign({ id: made.user.id, username: u, role: 'user', csrf: 'test' }, secret, { expiresIn: '1h' });
    srv.people[u] = { id: made.user.id, role: 'user' };
  }
  const Database = createRequire(new URL('../server/package.json', import.meta.url))('better-sqlite3');
  srv.q = (sql, ...a) => { const d = new Database(join(dir, `${name}.db`), { readonly: true, fileMustExist: true }); try { return d.prepare(sql).all(...a); } finally { d.close(); } };
  return srv;
}
async function web(srv, user, method, path, body) {
  const go = () => fetch(srv.base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${srv.tokens[user]}` }, body: body ? JSON.stringify(body) : undefined });
  // A kept-alive connection the server closed meanwhile (its 5 s idle
  // timeout, during a long phone run) fails once with "fetch failed".
  const r = await go().catch(e => { if (e?.message === 'fetch failed') return go(); throw e; });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const note = (srv, user, title) => web(srv, user, 'POST', '/api/notes', { title, body_md: `${title} body` });
const owners = (srv, title) => srv.q(`SELECT u.username FROM notes n JOIN users u ON u.id = n.user_id WHERE n.title = ? AND n.deleted_at IS NULL`, title).map(r => r.username).sort();

// One phone run: `code` uses `p` (fixtures/android-sync/app.mjs) and ends
// with p.done(result). The same `phone` name is the same phone, across runs.
// The phone runs as its own process, awaited (never spawnSync): a blocked
// event loop keeps fetch's idle-connection timer from running, so the next
// request here could reuse a connection the server had already closed
// ("other side closed").
function runNode(args, { timeout, ...opts }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('close', () => { clearTimeout(timer); resolve({ stdout, stderr }); });
  });
}
async function phone(name, srv, code, env = {}) {
  const prelude = `const { open } = await import(${JSON.stringify(new URL('app.mjs', fixtures).href)}); const p = await open();\n`;
  const db = join(dir, 'phone-' + name);
  const r = await runNode(['--import', new URL('register.mjs', fixtures).href, '--input-type=module', '-e', prelude + code], {
    cwd: root, timeout: 180_000,
    env: { ...process.env, NOTE_SERVER: srv.base, PHONE_DB: db, PHONE_JAR: db + '.cookies.json', PHONE_TOKENS: JSON.stringify(tokens()), PHONE_TOKENS_MORE: JSON.stringify(moreTokens()), ...env },
  });
  const line = (r.stdout || '').split('\n').find(l => l.startsWith('RESULT '));
  if (!line) throw new Error(`phone ${name} failed:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(line.slice(7));
}

let A = null, B = null;
// Every server's sessions, by address (the same server at localhost too).
const tokens = () => {
  const out = {};
  for (const s of servers) { const mine = s.phoneTokens(); out[s.base] = mine; out[s.base.replace('127.0.0.1', 'localhost')] = mine; }
  return out;
};
// Later sign-ins of one run: a few more sessions per person.
const moreTokens = () => {
  const out = {};
  for (const s of servers) {
    const sets = [s.phoneTokens(), s.phoneTokens(), s.phoneTokens(), s.phoneTokens()];
    const mine = Object.fromEntries(Object.keys(s.people).map((u) => [u, sets.map((t) => t[u])]));
    out[s.base] = mine; out[s.base.replace('127.0.0.1', 'localhost')] = mine;
  }
  return out;
};
test.before(async () => {
  if (!ready) return;
  A = await startServer('a');
  B = await startServer('b');
  for (const u of ['alice', 'bob']) for (const n of [1, 2]) await note(A, u, `${u} note ${n}`);
  await note(B, 'alice', 'alice on server b');
});
test.after(() => {
  for (const s of servers) { try { s.proc.kill(); } catch {} }
  if (dir) rmSync(dir, { recursive: true, force: true });
});

// ── Account switch ─────────────────────────────────────────────────────

test("signing in to another account shows only that account's notes, all of them", async (t) => {
  if (skip(t)) return;
  const r = await phone('switch', A, `
    await p.setupSignIn('bob'); await p.sync();
    const bob = await p.shown();
    await p.logout();
    const ok = await p.loginSignIn('alice'); await p.sync();
    const alice = await p.shown();
    await p.logout();
    await p.loginSignIn('bob'); await p.sync();
    p.done({ bob, ok, alice, bobAgain: await p.shown(), asked: p.asked });`);
  assert.deepEqual(r, {
    bob: ['bob note 1', 'bob note 2'], ok: true,
    alice: ['alice note 1', 'alice note 2'],
    bobAgain: ['bob note 1', 'bob note 2'], asked: [],
  });
});

test("another account's unsynced changes: Cancel signs out and keeps them for that account; they never reach the new one", async (t) => {
  if (skip(t)) return;
  const r = await phone('cancel', A, `
    await p.setupSignIn('bob'); await p.sync();
    await p.offline(async () => { await p.NotesNative.createNote({ title: 'bob offline cancel' }); await p.logout(); });
    p.answerWaiting(false);
    const ok = await p.loginSignIn('alice');
    const signedOut = !p.platform.getAuthToken();
    await p.sync();
    const left = (await p.rows()).map(n => n.title).sort();
    const again = await p.loginSignIn('bob'); await p.sync();
    p.done({ ok, signedOut, left, again, asked: p.asked, bob: await p.shown() });`);
  assert.deepEqual({ ...r, owner: owners(A, 'bob offline cancel') }, {
    ok: false, signedOut: true, asked: [{ kind: 'waiting', n: 1 }],
    left: ['bob note 1', 'bob note 2', 'bob offline cancel'],
    again: true, bob: ['bob note 1', 'bob note 2', 'bob offline cancel'],
    owner: ['bob'],
  }, "Cancel undoes the sign-in, Bob's copy and change stay, and it goes up as Bob, once");
});

test('Sign In Anyway discards the previous account\'s changes and gives a clean copy', async (t) => {
  if (skip(t)) return;
  const r = await phone('anyway', A, `
    await p.setupSignIn('bob'); await p.sync();
    await p.offline(async () => { await p.NotesNative.createNote({ title: 'bob offline anyway' }); await p.dbn.dbUpsertSetting('timezone', 'Europe/Paris'); await p.logout(); });
    p.answerWaiting(true);
    const ok = await p.loginSignIn('alice'); await p.sync(); await p.sync();
    p.done({ ok, asked: p.asked, alice: await p.shown(), settings: (await p.rows('user_settings')).length });`);
  assert.deepEqual({ ok: r.ok, asked: r.asked, alice: r.alice, owner: owners(A, 'bob offline anyway') },
    { ok: true, asked: [{ kind: 'waiting', n: 1 }], alice: ['alice note 1', 'alice note 2'], owner: [] },
    'a clean copy of Alice\'s notes; Bob\'s change is discarded, never sent as anyone');
});

test("a setting still waiting isn't asked about: the previous account keeps its own on the phone", async (t) => {
  if (skip(t)) return;
  const r = await phone('settingonly', A, `
    await p.setupSignIn('bob'); await p.sync();
    await p.offline(async () => { await p.dbn.dbUpsertSetting('timezone', 'Asia/Tokyo'); await p.logout(); });
    const ok = await p.loginSignIn('alice'); await p.sync();
    p.done({ ok, asked: p.asked, alice: await p.shown() });`);
  assert.deepEqual(r, { ok: true, asked: [], alice: ['alice note 1', 'alice note 2'] });
});

test('the same user id on another server is another account; the same server at another address is the same', async (t) => {
  if (skip(t)) return;
  const viaLocalhost = A.base.replace('127.0.0.1', 'localhost');
  const r = await phone('servers', A, `
    await p.setupSignIn('alice'); await p.sync();
    const a = await p.shown();
    const { DB } = await import(p.SRC + 'lib/db.js');
    DB.setSetting('aiModel', 'kept on server a');
    // The same server at another address: same instance id, nothing asked.
    p.platform.setServerUrl(${JSON.stringify(viaLocalhost)});
    await p.loginSignIn('alice'); await p.sync();
    const sameAgain = await p.shown();
    const settingAtSameServer = DB.getSetting('aiModel', null);
    await p.logout();
    // Another server, where alice is user 1 as well.
    await p.setupSignIn('alice', ${JSON.stringify(B.base)}); await p.sync();
    p.done({ a, sameAgain, settingAtSameServer, b: await p.shown(), settingOnB: DB.getSetting('aiModel', null), asked: p.asked });`);
  assert.deepEqual(r, {
    a: ['alice note 1', 'alice note 2'], sameAgain: ['alice note 1', 'alice note 2'], settingAtSameServer: 'kept on server a',
    b: ['alice on server b'], settingOnB: null, asked: [],
  }, "user 1 on server b sees neither the notes nor the settings of user 1 on server a");
});

test('a server that reports no instance id at another address is asked about', async (t) => {
  if (skip(t)) return;
  const viaLocalhost = A.base.replace('127.0.0.1', 'localhost');
  const r = await phone('ask', A, `
    p.net.noInstanceId = true;
    await p.setupSignIn('alice'); await p.sync();
    p.platform.setServerUrl(${JSON.stringify(viaLocalhost)});
    p.answerSameServer(false);
    await p.loginSignIn('alice'); await p.sync();
    p.done({ asked: p.asked, shown: await p.shown() });`);
  assert.deepEqual(r.asked, [{ kind: 'same_server' }]);
  assert.deepEqual(r.shown, ['alice note 1', 'alice note 2'], 'treated as another account: a clean copy, filled again');
});

test('a copy that could not be cleared shows the error, never the data', async (t) => {
  if (skip(t)) return;
  const r = await phone('clearfail', A, `
    await p.setupSignIn('bob'); await p.sync();
    await p.logout();
    await p.db.execute("CREATE TRIGGER keep_notes BEFORE DELETE ON notes BEGIN SELECT RAISE(ABORT, 'locked'); END;");
    const ok = await p.loginSignIn('alice');
    p.done({ ok, gate: p.la ? p.get(p.la.accountGate).state : null });`);
  assert.deepEqual(r, { ok: false, gate: 'error' });
});

test("the home screen widget never shows another account's notes, nor any while signed out", async (t) => {
  if (skip(t)) return;
  const r = await phone('widget', A, `
    const { refreshHomeWidget } = await import(p.SRC + 'lib/home-widget.js');
    const sent = async () => { globalThis.__widget = []; refreshHomeWidget({ now: true }); await p.sleep(300); return (globalThis.__widget || []).map(w => (w.notes || []).map(n => n.title).filter(x => / note \\d$/.test(x)).sort()); };
    await p.setupSignIn('bob'); await p.sync();
    const bob = await sent();
    await p.logout();
    const signedOut = await sent();
    await p.offline(async () => {});
    p.answerWaiting(true);
    const ok = await p.loginSignIn('alice'); await p.sync();
    p.done({ bob, signedOut, ok, alice: await sent() });`);
  assert.deepEqual(r.bob, [['bob note 1', 'bob note 2']]);
  assert.deepEqual(r.signedOut, [], 'nothing is sent while signed out');
  assert.deepEqual(r.alice, [['alice note 1', 'alice note 2']]);
});

test("the CookTrace link and shopping list in memory go with the account", async (t) => {
  if (skip(t)) return;
  const r = await phone('cooktrace', A, `
    const ct = await import(p.SRC + 'lib/cooktrace.js');
    await p.setupSignIn('bob');
    ct.cooktraceLink.set({ connected: true, url: 'https://ct.example', username: 'bob' });
    ct.shopping.set({ items: [{ name: 'bob milk' }], at: 1, loading: false, error: null, offline: false, pending: 0 });
    await p.logout();
    p.done({ link: p.get(ct.cooktraceLink), items: p.get(ct.shopping).items });`);
  assert.deepEqual(r, { link: null, items: null });
});

test('Connect from Settings sends rows synced with another server up as new; the pull never lands on them', async (t) => {
  if (skip(t)) return;
  const r = await phone('connect', A, `
    await p.setupSignIn('alice'); await p.sync();
    // Disconnect, then Connect to server b as its alice and choose Upload.
    await p.la.setLocalOwner();
    p.platform.setServerUrl(null);
    const { uploadLocalToServer } = await import(p.SRC + 'lib/migrate.js');
    const b = ${JSON.stringify(B.base)};
    p.platform.setAuthToken(JSON.parse(process.env.PHONE_TOKENS)[b].alice);
    await uploadLocalToServer({ serverUrl: b, authToken: p.platform.getAuthToken() });
    const me = await (await fetch(b + '/api/auth/me', { headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } })).json();
    await p.la.claimForServer(b, me.user.id, { created: me.user.created_at });
    localStorage.setItem('note:cachedUser', JSON.stringify(me.user));
    p.platform.setServerUrl(b);
    await p.sync(); await p.sync();
    p.done(await p.shown());`);
  assert.deepEqual(r, ['alice note 1', 'alice note 2', 'alice on server b']);
  assert.deepEqual(B.q(`SELECT title, COUNT(*) AS n FROM notes WHERE title LIKE 'alice note %' AND deleted_at IS NULL GROUP BY title ORDER BY title`),
    [{ title: 'alice note 1', n: 1 }, { title: 'alice note 2', n: 1 }], 'each went up once');
  assert.deepEqual(owners(A, 'alice on server b'), [], 'nothing of server b reached server a');
});

test('the same user id made at another time (a rebuilt server) is another account', async (t) => {
  if (skip(t)) return;
  const r = await phone('rebuilt', A, `
    await p.setupSignIn('bob'); await p.sync();
    const owner = JSON.parse(await p.dbn.dbGetMeta('account'));
    const rebuilt = { ...JSON.parse(localStorage.getItem('note:cachedUser')), created_at: '2030-01-01 00:00:00' };
    localStorage.setItem('note:cachedUser', JSON.stringify(rebuilt));
    const syncs = await p.la.localDataIsThisAccount();
    const m = await p.la.matchOwner(owner, rebuilt.id, p.S, rebuilt.created_at);
    p.done({ syncs, same: m.same, ready: p.la.accountReadyFor(p.get(p.la.accountGate), rebuilt) });`);
  assert.deepEqual(r, { syncs: false, same: false, ready: false }, 'no sync and no data until the account check runs again');
});

// ── Each row once ──────────────────────────────────────────────────────

test('the first sync stores every note once, whatever starts it', async (t) => {
  if (skip(t)) return;
  for (let i = 1; i <= 6; i++) await note(A, 'carol', `carol note ${i}`);
  const r = await phone('first', A, `
    await p.setupSignIn('carol');
    // What the app starts at once on opening: App.svelte's sync, the API
    // layer's first sync and its loop, coming back to the app, a manual
    // Sync Now.
    // Five first syncs in a row (the copy emptied in between), so a race
    // that only sometimes lines up can't hide.
    const rounds = [];
    for (let round = 0; round < 5; round++) {
      await p.sync(); await p.sleep(300); // nothing still running from the round before
      await p.db.run('DELETE FROM notes', []);
      await p.db.run("DELETE FROM sync_meta WHERE key = 'last_pull_at'", []);
      await Promise.all([p.syncMod.fullSync(), p.syncMod.fullSync(true), p.syncMod.fullSync(true), p.sync(), p.sync(), p.sync()]);
      await p.sleep(200);
      const rows = await p.rows();
      rounds.push({ count: rows.length, servers: new Set(rows.map(x => x.server_id)).size });
    }
    p.done(rounds);`, { PHONE_DELAY_MS: '30', PHONE_BRIDGE_MS: '2' });
  assert.deepEqual(r, Array(5).fill({ count: 6, servers: 6 }));
});

test('a note made offline goes up once, with several syncs at once', async (t) => {
  if (skip(t)) return;
  const r = await phone('offline', A, `
    await p.setupSignIn('carol'); await p.sync();
    // Five times over, so a race that only sometimes lines up can't hide.
    for (let round = 0; round < 5; round++) {
      await p.offline(() => p.NotesNative.createNote({ title: 'carol offline once ' + round }));
      await Promise.all([p.sync(), p.syncMod.fullSync(true), p.syncMod.fullSync(), p.sync(), p.sync()]);
    }
    await p.sleep(300); await p.sync();
    const rows = (await p.rows()).filter(x => x.title.startsWith('carol offline once '));
    p.done({ phone: rows.length, synced: rows.every(x => x.sync_status === 'synced') });`, { PHONE_DELAY_MS: '30', PHONE_BRIDGE_MS: '2' });
  assert.deepEqual(r, { phone: 5, synced: true });
  const made = A.q(`SELECT title, COUNT(*) AS n FROM notes WHERE title LIKE 'carol offline once %' AND deleted_at IS NULL GROUP BY title`);
  assert.deepEqual(made.map(m => m.n), [1, 1, 1, 1, 1], 'each went up once');
});

test('a create whose answer was lost is made once, and the pull matches it to the phone row', async (t) => {
  if (skip(t)) return;
  const r = await phone('lost', A, `
    await p.setupSignIn('carol'); await p.sync();
    const made = await p.NotesNative.createNote({ title: 'carol lost answer' });
    const before = (await p.rows()).find(x => x.id === made.id).created_at;
    p.net.dropAnswer = u => u.includes('/api/sync/push');
    await p.sync();
    await p.sync(); await p.sync();
    const rows = (await p.rows()).filter(x => x.title === 'carol lost answer');
    p.done({ phone: rows.length, createdAtKept: rows[0]?.created_at === before });`);
  assert.deepEqual(r, { phone: 1, createdAtKept: true });
  assert.deepEqual(owners(A, 'carol lost answer'), ['carol']);
});

test('a pull never changes when a phone row was made', async (t) => {
  if (skip(t)) return;
  const r = await phone('created', A, `
    await p.setupSignIn('carol'); await p.sync();
    const made = await p.NotesNative.createNote({ title: 'carol created at' });
    const before = (await p.rows()).find(x => x.id === made.id).created_at;
    await p.sleep(1100);
    await p.sync(); await p.sync();
    p.done((await p.rows()).find(x => x.id === made.id).created_at === before);`);
  assert.equal(r, true);
});

test('stress: many syncs at once on a slow network, with edits, make nothing twice', async (t) => {
  if (skip(t)) return;
  const r = await phone('stress', A, `
    await p.setupSignIn('carol');
    for (let round = 0; round < 3; round++) {
      const work = [];
      for (let i = 0; i < 4; i++) work.push(p.NotesNative.createNote({ title: 'stress ' + round + '-' + i }));
      for (let i = 0; i < 8; i++) work.push(p.sync());
      await Promise.all(work);
    }
    await p.sync(); await p.sync();
    const rows = (await p.rows()).filter(x => x.title.startsWith('stress '));
    p.done({ phone: rows.length, distinct: new Set(rows.map(x => x.title)).size, pending: rows.filter(x => x.sync_status !== 'synced').length });`, { PHONE_DELAY_MS: '40' });
  assert.deepEqual(r, { phone: 12, distinct: 12, pending: 0 });
  const made = A.q(`SELECT title, COUNT(*) AS n FROM notes WHERE title LIKE 'stress %' AND deleted_at IS NULL GROUP BY title`);
  assert.equal(made.length, 12);
  assert.ok(made.every(m => m.n === 1), JSON.stringify(made.filter(m => m.n > 1)));
});

test("a restored copy of the database gets its own install id (a marker backups leave out)", async (t) => {
  if (skip(t)) return;
  const first = await phone('marker', A, `p.done(await p.dbn.dbInstallId?.())`);
  for (const f of readdirSync(dir).filter(f => f.startsWith('phone-marker') && f.endsWith('.db'))) {
    copyFileSync(join(dir, f), join(dir, f.replace('phone-marker', 'phone-restored')));
  }
  const again = await phone('marker', A, `p.done(await p.dbn.dbInstallId?.())`);
  const restored = await phone('restored', A, `p.done(await p.dbn.dbInstallId?.())`);
  assert.ok(first);
  assert.equal(again, first, 'the same install keeps its id');
  assert.ok(restored && restored !== first, 'a copy without the marker takes a new one');
});

// ── The server's side ──────────────────────────────────────────────────

const push = (srv, user, notes) => web(srv, user, 'POST', '/api/sync/push', { tables: { notes } });
const pull = (srv, user, q = '') => web(srv, user, 'GET', `/api/sync/pull?since=1970-01-01T00:00:00${q}`);

test('the server makes a keyed create once per account, and tells only that account the key', async (t) => {
  if (skip(t)) return;
  const row = { client_id: 7, server_id: null, client_key: 'install-x:notes:7@2026-10-08 10:00:00', title: 'keyed once', body_md: '', kind: 'text', updated_at: '2026-10-08 10:00:00' };
  const first = await push(A, 'carol', [row]);
  const again = await push(A, 'carol', [row]);
  const other = await push(A, 'bob', [row]);
  assert.equal(first.tables.notes[0].server_id, again.tables.notes[0].server_id, 'the same key: the same row');
  assert.notEqual(other.tables.notes[0].server_id, first.tables.notes[0].server_id, "another account's key is its own");
  assert.deepEqual(owners(A, 'keyed once'), ['bob', 'carol']);
  const mine = (await pull(A, 'carol', '&keys=1')).tables.notes.find(n => n.title === 'keyed once');
  assert.equal(mine.client_key, row.client_key, 'the app that asks gets its key back');
  const old = (await pull(A, 'carol')).tables.notes.find(n => n.title === 'keyed once');
  assert.equal('client_key' in old, false, 'an older app, which stores every column it gets, never gets it');
  // Shared with alice: she sees the note, not carol's install key.
  await web(A, 'carol', 'POST', `/api/notes/${first.tables.notes[0].server_id}/members`, { username: 'alice', role: 'view' });
  const theirs = (await pull(A, 'alice', '&keys=1')).tables.notes.find(n => n.title === 'keyed once');
  assert.ok(theirs);
  assert.equal(theirs.client_key ?? null, null);
});

test('the server reports an instance id that stays the same', async (t) => {
  if (skip(t)) return;
  const a1 = await (await fetch(A.base + '/api/auth/status')).json();
  const a2 = await (await fetch(A.base + '/api/auth/status')).json();
  const b = await (await fetch(B.base + '/api/auth/status')).json();
  assert.ok(a1.instance_id);
  assert.equal(a1.instance_id, a2.instance_id);
  assert.notEqual(a1.instance_id, b.instance_id);
  assert.equal(a1.sync_version, 2);
});

// ── Settings, reminders and the diagnostic log across accounts ─────────

test("the previous account's setting changed offline survives another account's sign-in and Cancel, and goes up as theirs", async (t) => {
  if (skip(t)) return;
  await web(A, 'alice', 'PUT', '/api/settings', { key: 'dateFormat', value: 'EU' });
  await web(A, 'bob', 'PUT', '/api/settings', { key: 'dateFormat', value: 'US' });
  const r = await phone('setting-cancel', A, `
    await p.setupSignIn('bob'); await p.sync();
    await p.offline(async () => { p.settings.dateFormat.set('ISO'); await p.sleep(900); await p.logout(); });
    p.answerWaiting(false);
    await p.NotesNative.createNote({ title: 'keeps the ask' });
    const ok = await p.loginSignIn('alice');
    await p.sleep(300);
    const pendingAfterCancel = (await p.rows('user_settings')).filter(x => x.key === 'dateFormat').map(x => ({ value: x.value, status: x.sync_status }));
    await p.loginSignIn('bob'); await p.sync(); await p.sleep(300);
    const { DB } = await import(p.SRC + 'lib/db.js');
    p.done({ ok, pendingAfterCancel, shown: DB.getSetting('dateFormat', null) });`);
  const bobOnServer = A.q(`SELECT s.value FROM user_settings s JOIN users u ON u.id = s.user_id WHERE u.username = 'bob' AND s.key = 'dateFormat'`).map(x => JSON.parse(x.value));
  assert.deepEqual({ ...r, bobOnServer }, { ok: false, pendingAfterCancel: [{ value: '"ISO"', status: 'pending' }], shown: 'ISO', bobOnServer: ['ISO'] });
});

test('a setting sent straight to the server is marked sent on the phone', async (t) => {
  if (skip(t)) return;
  const r = await phone('setting-sent', A, `
    await p.setupSignIn('carol'); await p.sync();
    // Only the direct push: no sync can send it (and mark it) meanwhile.
    p.net.block = u => u.includes('/api/sync/');
    p.settings.timeFormat.set('24h');
    await p.sleep(1500);
    p.done((await p.rows('user_settings')).filter(x => x.key === 'timeFormat').map(x => x.sync_status));`);
  assert.deepEqual(r, ['synced']);
});

test('a setting changed on the web applies on the phone with the sync; the newer change wins', async (t) => {
  if (skip(t)) return;
  const r = await phone('settings-live', B, `
    await p.setupSignIn('carol'); await p.sync();
    const { DB } = await import(p.SRC + 'lib/db.js');
    const before = p.get(p.settings.dateFormat);
    const told = [];
    addEventListener('wl:setting', e => told.push(e.detail.key));
    const web = (key, value) => p.net.web(p.S + '/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + p.platform.getAuthToken() }, body: JSON.stringify({ key, value }) });
    // Changed on the phone with the direct save failing: waiting for the sync.
    const offline = async (store, value) => { p.net.block = u => u.endsWith('/api/settings'); store.set(value); await p.sleep(900); p.net.block = null; };
    await web('dateFormat', 'EU'); await web('noteOrder', [3, 1, 2]); await web('appearance', 'dark');
    await offline(p.settings.timeFormat, '24h'); await p.sleep(1200); await web('timeFormat', '12h'); // the web's is newer
    await web('startPage', '/tasks'); await p.sleep(1200); await offline(p.settings.startPage, '/labels'); // the phone's is newer
    const at = p.net.sent.length;
    await p.sync(); await p.sync();
    p.done({
      before, after: p.get(p.settings.dateFormat), order: p.get(p.settings.noteOrder), appearance: DB.getSetting('appearance', 'system'),
      time: p.get(p.settings.timeFormat), start: p.get(p.settings.startPage),
      told: [...new Set(told)].sort(),
      sentBack: p.net.sent.slice(at).filter(e => e.method === 'PUT' && e.url.startsWith('/api/settings')).length,
    });`);
  assert.deepEqual(r, {
    before: 'US', after: 'EU', order: [3, 1, 2], appearance: 'system', time: '12h', start: '/labels',
    told: ['dateFormat', 'noteOrder', 'startPage', 'timeFormat'], sentBack: 0,
  }, "no restart needed; the phone's own appearance is never the server's; the newer of two changes shows; nothing pulled is sent back");
  const there = Object.fromEntries(B.q(`SELECT s.key, s.value FROM user_settings s JOIN users u ON u.id = s.user_id WHERE u.username = 'carol' AND s.key IN ('timeFormat', 'startPage')`).map(x => [x.key, JSON.parse(x.value)]));
  assert.deepEqual(there, { timeFormat: '12h', startPage: '/labels' });
});

test('Clear All Settings on the web resets the phone too; a change made on the phone after it stays', async (t) => {
  if (skip(t)) return;
  const r = await phone('settings-reset', B, `
    await p.setupSignIn('bob');
    const web = (method, key, value) => p.net.web(p.S + '/api/settings', { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + p.platform.getAuthToken() }, body: key ? JSON.stringify({ key, value }) : undefined });
    for (const [k, v] of Object.entries({ dateFormat: 'EU', noteOrder: [3, 1, 2], aiAssistantName: 'Iris', labelOrder: 'used' })) await web('PUT', k, v);
    await p.sync();
    const before = { date: p.get(p.settings.dateFormat), name: p.get(p.settings.aiAssistantName), labels: p.get(p.settings.labelOrder) };
    const offline = async (store, value) => { p.net.block = u => u.endsWith('/api/settings'); store.set(value); await p.sleep(900); p.net.block = null; };
    await offline(p.settings.tasksGroupBy, 'note'); // before the reset
    await p.sleep(2100);
    await web('DELETE');
    await p.sleep(2100);
    await offline(p.settings.aiAssistantName, 'Nova'); // after it
    // And one made on the phone while the sync's pull is out.
    p.net.block = u => { if (u.includes('/api/sync/pull')) { p.net.block = null; p.settings.labelOrder.set('custom'); } return false; };
    const at = p.net.sent.length;
    await p.sync();
    const first = { date: p.get(p.settings.dateFormat), order: p.get(p.settings.noteOrder), labels: p.get(p.settings.labelOrder) };
    await p.sleep(1000);
    await p.sync();
    const there = await (await web('GET')).json();
    const after = { date: p.get(p.settings.dateFormat), order: p.get(p.settings.noteOrder), tasks: p.get(p.settings.tasksGroupBy), name: p.get(p.settings.aiAssistantName), labels: p.get(p.settings.labelOrder) };
    const waiting = (await p.rows('user_settings')).filter(x => x.sync_status !== 'synced').map(x => x.key);
    const sentBack = p.net.sent.slice(at).filter(e => e.method === 'PUT' && e.url.startsWith('/api/settings')).map(e => e.url);
    // Reset again while another account uses the phone: its copy is made
    // again for that account, and once back the reset still applies.
    // Bob on the web: a session of its own, since Sign Out ends the phone's.
    const bobToken = JSON.parse(process.env.PHONE_TOKENS_MORE)[p.S].bob[3];
    await p.logout(); await p.loginSignIn('carol'); await p.sync();
    await p.net.web(p.S + '/api/settings', { method: 'DELETE', headers: { Authorization: 'Bearer ' + bobToken } });
    await p.sleep(1100);
    await p.logout(); await p.loginSignIn('bob'); await p.sync();
    const back = p.get(p.settings.aiAssistantName);
    // A change made on screen after a pull began stays over what it brings.
    const t0 = Date.now();
    p.settings.listGroupBy.set('label'); p.settings.startPage.set('/tasks');
    p.settings.applyServerSettings({ startPage: '/labels', timeFormat: '24h' }, { skip: k => p.settings.changedSince(k, t0), reset: ['startPage'] });
    const kept = { start: p.get(p.settings.startPage), time: p.get(p.settings.timeFormat), group: p.get(p.settings.listGroupBy) };
    p.done({
      before, first, back, kept, after, there, waiting, sentBack,
    });`);
  assert.deepEqual(r, {
    before: { date: 'EU', name: 'Iris', labels: 'used' },
    first: { date: 'US', order: [], labels: 'custom' },
    after: { date: 'US', order: [], tasks: 'due', name: 'Nova', labels: 'custom' },
    there: { aiAssistantName: 'Nova', labelOrder: 'custom' },
    back: 'Trace',
    kept: { start: '/tasks', time: '24h', group: 'label' },
    waiting: [],
    sentBack: ['/api/settings'],
  }, 'back to the defaults at the sync; a change made on the phone after the reset stays and goes up (the one PUT is its own save); one made before it is reset too');
});

test("signing out stops the account's reminders; another account gets only its own once its copy is current", async (t) => {
  if (skip(t)) return;
  const soon = new Date(Date.now() + 86400000).toISOString().replace('T', ' ').slice(0, 19);
  await web(A, 'alice', 'POST', '/api/notes', { title: 'alice reminder', body_md: '', reminder_at: soon });
  const r = await phone('reminders', A, `
    await p.setupSignIn('bob'); await p.sync();
    await p.NotesNative.createNote({ title: 'bob reminder', reminder_at: ${JSON.stringify(soon)} });
    p.reminders.rescheduleReminders(); await p.sleep(700);
    const bobArmed = globalThis.__reminders.at(-1);
    await p.logout(); await p.sleep(700);
    const afterSignOut = globalThis.__reminders.at(-1);
    p.answerWaiting(true);
    await p.loginSignIn('alice'); await p.sync(); await p.sleep(200);
    p.reminders.rescheduleReminders(); await p.sleep(700);
    p.done({ bobArmed, afterSignOut, alice: globalThis.__reminders.at(-1), everArmedBobAfterSignOut: globalThis.__reminders.slice(globalThis.__reminders.indexOf(afterSignOut)).some(l => l.includes('bob reminder')) });`);
  assert.deepEqual(r, { bobArmed: ['bob reminder'], afterSignOut: [], alice: ['alice reminder'], everArmedBobAfterSignOut: false });
});

test('the diagnostic log never holds a secret, in verbose mode either', async (t) => {
  if (skip(t)) return;
  const r = await phone('log', A, `
    const log = await import(p.SRC + 'lib/log-capture.js');
    log.setVerboseLogging(true);
    await p.setupSignIn('carol'); await p.sync();
    p.settings.aiApiKey.set('sk-proj-NEVERLOGTHIS1234567890');
    await p.sleep(1200);
    console.log('[app] deep link received:', 'notetrace://oidc-callback/?code=NEVERCODE123&id_token_hint=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJlLWhlcmU');
    const text = log.getLogBufferText();
    p.done({ key: text.includes('NEVERLOGTHIS'), code: text.includes('NEVERCODE'), idToken: text.includes('eyJhbGciOiJSUzI1NiJ9'), named: /aiApiKey/.test(text) });`);
  assert.deepEqual(r, { key: false, code: false, idToken: false, named: true }, 'the key name shows, never its value');
});

// ── The last small ones ────────────────────────────────────────────────

test('closing "Is This the Same Server?" without an answer clears nothing, sends nothing, and asks again', async (t) => {
  if (skip(t)) return;
  const viaLocalhost = A.base.replace('127.0.0.1', 'localhost');
  const r = await phone('dismiss', A, `
    p.net.noInstanceId = true;
    await p.setupSignIn('alice'); await p.sync();
    await p.offline(() => p.NotesNative.createNote({ title: 'alice waiting through a dismiss' }));
    const before = (await p.rows()).map(n => n.title + ':' + n.sync_status).sort();
    p.platform.setServerUrl(${JSON.stringify(viaLocalhost)});
    p.answerSameServer(null);
    const ok = await p.loginSignIn('alice');
    const signedOut = !p.platform.getAuthToken();
    const after = (await p.rows()).map(n => n.title + ':' + n.sync_status).sort();
    const kept = after.length === before.length && after.every((x, i) => x === before[i]) && after.includes('alice waiting through a dismiss:pending');
    const again = await p.loginSignIn('alice');
    p.done({ ok, signedOut, kept, again, asked: p.asked });`);
  assert.deepEqual(r, {
    ok: false, signedOut: true,
    kept: true,
    again: false, asked: [{ kind: 'same_server' }, { kind: 'same_server' }],
  });
  assert.deepEqual(owners(A, 'alice waiting through a dismiss'), [], 'nothing went up');
});

test('Disconnect, then Connect again to the same account with Upload: only what was made since goes up, once', async (t) => {
  if (skip(t)) return;
  for (const n of [1, 2]) await note(A, 'carol', `carol before disconnect ${n}`);
  const r = await phone('reconnect', A, `
    await p.setupSignIn('carol'); await p.sync();
    // Settings > Server > Disconnect & Use Locally.
    await p.la?.setLocalOwner?.();
    p.platform.setServerUrl(null); p.platform.setAuthToken(null); p.platform.setNativeMode('local');
    await p.NotesNative.createNote({ title: 'carol made while disconnected' });
    const before = (await p.rows()).find(n => n.title === 'carol before disconnect 1');
    await p.NotesNative.updateNote(before.id, { title: 'carol before disconnect 1 (edited offline)' });
    // Settings > Server > Connect as carol, Upload Phone to Server (SettingsServerConnection.svelte).
    const tok = JSON.parse(process.env.PHONE_TOKENS)[p.S].carol;
    p.platform.setAuthToken(tok);
    const me = await (await fetch(p.S + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tok } })).json();
    const same = p.la?.cameFromThisAccount ? await p.la.cameFromThisAccount(p.S, me.user) : false;
    const { uploadLocalToServer } = await import(p.SRC + 'lib/migrate.js');
    await uploadLocalToServer({ serverUrl: p.S, authToken: tok, keepIds: same });
    await p.la?.claimForServer?.(p.S, me.user.id, { created: me.user.created_at, sameAccount: same });
    localStorage.setItem('note:cachedUser', JSON.stringify(me.user));
    p.platform.setServerUrl(p.S); p.platform.setNativeMode('server');
    await p.sync(); await p.sync();
    p.done({ same, phone: (await p.rows()).filter(n => /^carol (before|made)/.test(n.title)).map(n => n.title).sort() });`);
  assert.equal(r.same, true);
  assert.deepEqual(r.phone, ['carol before disconnect 1 (edited offline)', 'carol before disconnect 2', 'carol made while disconnected']);
  const onServer = A.q(`SELECT n.title, COUNT(*) AS n FROM notes n JOIN users u ON u.id = n.user_id WHERE u.username = 'carol' AND n.title LIKE 'carol %' AND n.title NOT LIKE 'carol note %' AND n.title NOT LIKE 'carol offline%' AND n.title NOT LIKE 'carol lost%' AND n.title NOT LIKE 'carol created%' AND n.deleted_at IS NULL GROUP BY n.title ORDER BY n.title`);
  assert.deepEqual(onServer, [
    { title: 'carol before disconnect 1 (edited offline)', n: 1 },
    { title: 'carol before disconnect 2', n: 1 },
    { title: 'carol made while disconnected', n: 1 },
  ], 'no second copy of anything');
});

test('a forced sync asked for while one runs runs again right after it, never alongside', async (t) => {
  if (skip(t)) return;
  const r = await phone('forced', A, `
    await p.setupSignIn('carol'); await p.sync();
    const S = p.S, tok = JSON.parse(process.env.PHONE_TOKENS)[S].carol;
    let inPull = 0, most = 0;
    const real = globalThis.fetch;
    globalThis.fetch = async (u, i) => { const pull = String(u).includes('/api/sync/pull'); if (pull) { inPull++; most = Math.max(most, inPull); } try { return await real(u, i); } finally { if (pull) inPull--; } };
    const first = p.syncMod.fullSync(true);
    await p.sleep(5);
    await fetch(S + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ title: 'made during a sync', body_md: '' }) });
    const forced = await p.syncMod.fullSync(false, true, true);
    await first;
    p.done({ ok: forced.ok, here: (await p.rows()).some(n => n.title === 'made during a sync'), most });`, { PHONE_DELAY_MS: '40' });
  assert.deepEqual(r, { ok: true, here: true, most: 1 });
});

test('a list setting changed on the phone reaches the server as a list, not as text', async (t) => {
  if (skip(t)) return;
  const r = await phone('list-setting', A, `
    await p.setupSignIn('carol'); await p.sync();
    await p.offline(async () => { p.settings.noteOrder.set([3, 1, 2]); p.settings.noteTemplates.set([{ id: 't1', name: 'Daily', body: 'x' }]); await p.sleep(900); });
    await p.sync(); await p.sleep(300);
    const res = await fetch(p.S + '/api/settings', { headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } });
    const all = await res.json();
    p.done({ noteOrder: all.noteOrder, noteTemplates: all.noteTemplates });`);
  assert.deepEqual(r, { noteOrder: [3, 1, 2], noteTemplates: [{ id: 't1', name: 'Daily', body: 'x' }] });
});

test('Disconnect keeps which account the data came from; a sync meanwhile, or a restored backup, never mixes it up', async (t) => {
  if (skip(t)) return;
  const r = await phone('origin', A, `
    await p.setupSignIn('carol'); await p.sync();
    const tok = p.platform.getAuthToken();
    const me = await (await fetch(p.S + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tok } })).json();
    await p.la.setLocalOwner();
    // A sync that still runs with the old session (a timer) between Disconnect and the reload.
    const during = await p.syncMod.fullSync(true);
    const keptWas = !!JSON.parse(await p.dbn.dbGetMeta('account')).was;
    const same = await p.la.cameFromThisAccount(p.S, me.user);
    const { importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
    await importLocalSnapshot({ format: 'notetrace-local-snapshot', tables: {} });
    const afterRestore = await p.la.cameFromThisAccount(p.S, me.user);
    p.done({ during: during.reason, keptWas, same, afterRestore });`);
  assert.deepEqual(r, { during: 'other_account', keptWas: true, same: true, afterRestore: false });
});

test('closing "Is This the Same Server?" while connecting from Settings decides nothing', async (t) => {
  if (skip(t)) return;
  const viaLocalhost = A.base.replace('127.0.0.1', 'localhost');
  const r = await phone('connect-dismiss', A, `
    p.net.noInstanceId = true;
    await p.setupSignIn('carol'); await p.sync();
    const tok = p.platform.getAuthToken();
    const me = await (await fetch(p.S + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tok } })).json();
    await p.la.setLocalOwner();
    const answer = await p.la.cameFromThisAccount(${JSON.stringify(viaLocalhost)}, me.user, { sameServer: async () => null });
    p.done({ answer });`);
  assert.deepEqual(r, { answer: null }, 'the connect stops (SettingsServerConnection.svelte cancels it)');
});

test('a forced sync asked for before a change of account never runs after it', async (t) => {
  if (skip(t)) return;
  const r = await phone('forced-stop', A, `
    await p.setupSignIn('carol'); await p.sync();
    const first = p.syncMod.fullSync(true);
    const forced = p.syncMod.fullSync(false, true, true);
    p.la.bumpAccountGeneration();
    await p.syncMod.stopSync();
    await first;
    p.done((await forced).reason);`, { PHONE_DELAY_MS: '40' });
  assert.equal(r, 'stopped');
});

// ── A note edited on the phone and deleted elsewhere; restored backups ──

const liveItems = (srv, noteId) => srv.q(`SELECT text FROM checklist_items WHERE note_id = ? AND deleted_at IS NULL ORDER BY text`, noteId).map(r => r.text);
const noteRow = (srv, id) => srv.q(`SELECT title, deleted_at IS NOT NULL AS gone FROM notes WHERE id = ?`, id)[0];
const list = async (title) => web(A, 'carol', 'POST', '/api/notes', { title, kind: 'checklist', items: [{ text: 'eggs' }, { text: 'milk' }] });

test('an edit made on the phone after the note was deleted elsewhere brings it back, items and all, everywhere', async (t) => {
  if (skip(t)) return;
  const n = await list('A1 list');
  const r = await phone('a1', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      // Deleted on the web while this phone is offline, then edited here.
      await p.net.web(p.S + '/api/notes/${n.id}/forever', { method: 'DELETE', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } });
      await p.sleep(1100);
      await p.NotesNative.updateNote(local.id, { title: 'A1 list edited' });
      const milk = (await p.NotesNative.getNote(local.id)).items.find(i => i.text === 'milk');
      await p.NotesNative.updateItem(local.id, milk.uuid, { text: 'oat milk' });
    });
    await p.sync(); await p.sync();
    p.done({ shown: (await p.shown()).filter(x => x.startsWith('A1')), items: await p.items(local.id), waiting: await p.waiting(), dropped: p.dropped });`);
  assert.deepEqual({ ...r, server: noteRow(A, n.id), serverItems: liveItems(A, n.id) }, {
    shown: ['A1 list edited'], items: ['eggs', 'oat milk'], waiting: 0, dropped: [],
    server: { title: 'A1 list edited', gone: 0 }, serverItems: ['eggs', 'oat milk'],
  });
});

test('an edit older than the delete is dropped on the phone, reported, and never left waiting', async (t) => {
  if (skip(t)) return;
  const n = await list('A2 list');
  const r = await phone('a2', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.NotesNative.updateNote(local.id, { title: 'A2 list edited' });
      const milk = (await p.NotesNative.getNote(local.id)).items.find(i => i.text === 'milk');
      await p.NotesNative.updateItem(local.id, milk.uuid, { text: 'oat milk' });
      await p.sleep(1100);
      // Deleted on the web after the phone's offline edit.
      await p.net.web(p.S + '/api/notes/${n.id}/forever', { method: 'DELETE', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } });
    });
    await p.sync(); await p.sync();
    p.done({ shown: (await p.shown()).filter(x => x.startsWith('A2')), waiting: await p.waiting(), dropped: p.dropped });`);
  assert.deepEqual({ ...r, server: noteRow(A, n.id) }, {
    shown: [], waiting: 0, dropped: ['A2 list edited'], server: { title: 'A2 list', gone: 1 },
  });
});

test('only a checklist item edited after the delete still brings the note back', async (t) => {
  if (skip(t)) return;
  const n = await list('A3 list');
  const r = await phone('a3', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.net.web(p.S + '/api/notes/${n.id}/forever', { method: 'DELETE', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } });
      await p.sleep(1100);
      const eggs = (await p.NotesNative.getNote(local.id)).items.find(i => i.text === 'eggs');
      await p.NotesNative.updateItem(local.id, eggs.uuid, { checked: true });
    });
    await p.sync(); await p.sync();
    p.done({ shown: (await p.shown()).filter(x => x.startsWith('A3')), waiting: await p.waiting() });`);
  assert.deepEqual({ ...r, server: noteRow(A, n.id), serverItems: liveItems(A, n.id) }, {
    shown: ['A3 list'], waiting: 0, server: { title: 'A3 list', gone: 0 }, serverItems: ['eggs', 'milk'],
  });
});

test("a row the server no longer has, or another account's, goes up once as this account's and never touches the other", async (t) => {
  if (skip(t)) return;
  const alices = await web(A, 'alice', 'POST', '/api/notes', { title: 'alice private A4', body_md: 'hers' });
  const r = await phone('a4', A, `
    await p.setupSignIn('carol'); await p.sync();
    const lost = await p.NotesNative.createNote({ title: 'A4 lost on the server' });
    const foreign = await p.NotesNative.createNote({ title: 'A4 points at alice' });
    await p.db.run('UPDATE notes SET server_id = 987654 WHERE id = ?', [lost.id]);
    await p.db.run('UPDATE notes SET server_id = ? WHERE id = ?', [${alices.id}, foreign.id]);
    await p.sync(); await p.sync(); await p.sync();
    p.done({ waiting: await p.waiting() });`);
  assert.equal(r.waiting, 0);
  assert.deepEqual(owners(A, 'A4 lost on the server'), ['carol']);
  assert.deepEqual(owners(A, 'A4 points at alice'), ['carol']);
  assert.deepEqual(A.q(`SELECT title, body_md FROM notes WHERE id = ?`, alices.id), [{ title: 'alice private A4', body_md: 'hers' }], "alice's note untouched");
});

test('a backup from this account restored while connected keeps its ids, catches up with the server, and makes nothing twice', async (t) => {
  if (skip(t)) return;
  const keep = await web(A, 'carol', 'POST', '/api/notes', { title: 'B1 kept', body_md: 'v1' });
  const gone = await web(A, 'carol', 'POST', '/api/notes', { title: 'B1 deleted later', body_md: '' });
  const r = await phone('b1', A, `
    await p.setupSignIn('carol'); await p.sync();
    const { exportLocalSnapshot, importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
    const snap = JSON.parse(JSON.stringify(await exportLocalSnapshot({ includeImages: false })));
    const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + p.platform.getAuthToken() };
    await fetch(p.S + '/api/notes/${keep.id}', { method: 'PATCH', headers: H, body: JSON.stringify({ body_md: 'v2 from the web' }) });
    await fetch(p.S + '/api/notes/${gone.id}/forever', { method: 'DELETE', headers: H });
    await p.sync();
    await importLocalSnapshot(snap);
    await p.sync(); await p.sync();
    const rows = await p.rows();
    p.done({ shown: (await p.shown()).filter(x => x.startsWith('B1')), kept: rows.find(x => x.title === 'B1 kept')?.body_md, waiting: await p.waiting() });`);
  assert.deepEqual(r, { shown: ['B1 kept'], kept: 'v2 from the web', waiting: 0 });
  assert.deepEqual(A.q(`SELECT title, COUNT(*) AS n FROM notes WHERE title LIKE 'B1 %' GROUP BY title ORDER BY title`), [{ title: 'B1 deleted later', n: 1 }, { title: 'B1 kept', n: 1 }]);
});

test("a backup from another account, or with no account, goes up as new once and never writes into the other account's notes", async (t) => {
  if (skip(t)) return;
  await web(A, 'alice', 'POST', '/api/notes', { title: 'B2 alice note', body_md: 'alice body' });
  const snapFile = join(dir, 'alice-snapshot.json');
  await phone('b2-alice', A, `
    await p.setupSignIn('alice'); await p.sync();
    const one = (await p.rows()).find(x => x.title === 'B2 alice note');
    await p.NotesNative.updateNote(one.id, { body_md: 'edited in the backup' });
    const { exportLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
    (await import('node:fs')).writeFileSync(${JSON.stringify(snapFile)}, JSON.stringify(await exportLocalSnapshot({ includeImages: false })));
    p.done(true);`);
  const aliceBefore = A.q(`SELECT id, title, body_md, deleted_at FROM notes n WHERE user_id = (SELECT id FROM users WHERE username = 'alice') ORDER BY id`);
  const r = await phone('b2', A, `
    await p.setupSignIn('carol'); await p.sync();
    const { importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
    const snap = JSON.parse((await import('node:fs')).readFileSync(${JSON.stringify(snapFile)}, 'utf8'));
    await importLocalSnapshot(snap); await p.sync(); await p.sync();
    await importLocalSnapshot(snap); await p.sync(); await p.sync();
    const untagged = { ...snap }; delete untagged.account;
    await importLocalSnapshot(untagged); await p.sync(); await p.sync();
    p.done({ waiting: await p.waiting(), shown: (await p.shown()).filter(x => x.startsWith('B2')) });`);
  assert.deepEqual(r, { waiting: 0, shown: ['B2 alice note'] });
  assert.deepEqual(A.q(`SELECT title, body_md, COUNT(*) AS n FROM notes WHERE user_id = (SELECT id FROM users WHERE username = 'carol') AND title = 'B2 alice note' GROUP BY title, body_md`),
    [{ title: 'B2 alice note', body_md: 'edited in the backup', n: 1 }], "once in carol's account, whatever the re-runs");
  assert.deepEqual(A.q(`SELECT id, title, body_md, deleted_at FROM notes n WHERE user_id = (SELECT id FROM users WHERE username = 'alice') ORDER BY id`), aliceBefore, "alice's notes untouched");
});

// A webhook receiver (POST /hook, each signature checked) and a stand-in
// ntfy server (a POST anywhere else: the push's title). GET lists both.
async function hookReceiver() {
  const got = [], pushes = [], secrets = new Set();
  const srv = createHttpServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ got, pushes })); return; }
      if (req.url !== '/hook') {
        const title = String(req.headers.title || '');
        const b = title.match(/^=\?UTF-8\?B\?(.*)\?=$/i);
        pushes.push(b ? Buffer.from(b[1], 'base64').toString('utf8') : title);
        res.writeHead(200).end('ok');
        return;
      }
      let env = {};
      try { env = JSON.parse(raw); } catch { /* counted as unsigned */ }
      const sig = req.headers['x-notetrace-signature'];
      got.push({ event: env.event, data: env.data, signed: [...secrets].some(x => sig === `sha256=${createHmac('sha256', x).update(raw).digest('hex')}`) });
      res.writeHead(200).end('ok');
    });
  });
  const port = await freePort();
  await new Promise(r => srv.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${port}`, got, pushes, secrets, close: () => new Promise(r => srv.close(r)) };
}

test("a backup from another account restored while connected sends no note.created and no reminder already due again; what's written after still does", { timeout: 300_000 }, async (t) => {
  if (skip(t)) return;
  const hooks = await hookReceiver();
  try {
    const C = await startServer('hooks', { WEBHOOKS_ENABLED: '1', ALLOW_PRIVATE_WEBHOOK_URLS: '1', API_RATE_LIMIT_PER_MIN: '1000' });
    const made = await web(C, 'alice', 'POST', '/api/admin/webhooks', { url: `${hooks.url}/hook`, events: ['note.created', 'reminder.fired'] });
    assert.ok(made.secret, JSON.stringify(made));
    hooks.secrets.add(made.secret);
    await web(C, 'alice', 'PUT', '/api/settings/bulk', { settings: { notifPushService: 'ntfy', ntfyUrl: hooks.url, ntfyTopic: 'restore-test' } });
    // Bob's backup, taken on his phone: three notes, one whose reminder came
    // due half an hour ago (his phone showed it) and one still to come.
    const snapFile = join(dir, 'bob-hooks-snapshot.json');
    await phone('hooks-bob', C, `
      await p.setupSignIn('bob');
      await p.offline(async () => {
        for (const n of [1, 2, 3]) await p.NotesNative.createNote({ title: 'Restored ' + n, body_md: 'from the backup' });
        await p.NotesNative.createNote({ title: 'Restored, already due', reminder_at: new Date(Date.now() - 30 * 60000).toISOString() });
        await p.NotesNative.createNote({ title: 'Restored, still to come', reminder_at: new Date(Date.now() + 90000).toISOString() });
      });
      const { exportLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
      (await import('node:fs')).writeFileSync(${JSON.stringify(snapFile)}, JSON.stringify(await exportLocalSnapshot({ includeImages: false })));
      p.done(true);`);
    // What reached the receiver since `from`, once it goes quiet.
    const created = async (from) => {
      let last = -1;
      for (let i = 0; i < 40 && hooks.got.length !== last; i++) { last = hooks.got.length; await sleep(300); }
      return hooks.got.slice(from).filter(d => d.event === 'note.created').map(d => d.data.title).sort();
    };
    // Alice restores it into her connected app.
    const from = hooks.got.length;
    const r = await phone('hooks-alice', C, `
      await p.setupSignIn('alice'); await p.sync();
      const { importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
      const snap = JSON.parse((await import('node:fs')).readFileSync(${JSON.stringify(snapFile)}, 'utf8'));
      const as = (await importLocalSnapshot(snap)).as;
      await p.sync(); await p.sync();
      p.done({ as, waiting: await p.waiting() });`);
    assert.deepEqual(r, { as: 'other', waiting: 0 });
    assert.deepEqual(await created(from), [], 'the restore sent no note.created');
    // Then, on the same phone, she writes a note, its reminder due half an
    // hour ago too.
    const next = hooks.got.length;
    const w = await phone('hooks-alice', C, `
      await p.loginSignIn('alice');
      await p.NotesNative.createNote({ title: 'Written now, due', reminder_at: new Date(Date.now() - 30 * 60000).toISOString() });
      await p.sync();
      p.done({ waiting: await p.waiting() });`);
    assert.deepEqual(w, { waiting: 0 });
    assert.deepEqual(await created(next), ['Written now, due'], 'a note written after it sends one');
    assert.deepEqual(owners(C, 'Restored 1'), ['alice'], 'the backup went up');
    // The scheduler looks every minute: wait for the two that should come.
    const fired = () => hooks.got.filter(d => d.event === 'reminder.fired').map(d => d.data.title);
    for (let i = 0; i < 400 && !(fired().includes('Written now, due') && fired().includes('Restored, still to come')); i++) await sleep(500);
    await sleep(1500);
    assert.deepEqual(fired().sort(), ['Restored, still to come', 'Written now, due']);
    assert.ok(hooks.pushes.some(x => x.includes('Written now, due')), 'ntfy got the note written now');
    assert.ok(hooks.pushes.some(x => x.includes('Restored, still to come')), 'ntfy got the restored reminder still to come');
    assert.ok(!hooks.pushes.some(x => x.includes('Restored, already due')), 'ntfy got nothing for the restored reminder already due');
    assert.ok(hooks.got.every(d => d.signed), 'every delivery signed');
  } finally { await hooks.close(); }
});

test("a backup from this account restored while connected: its notes that go up as new (never synced) send no note.created", { timeout: 120_000 }, async (t) => {
  if (skip(t)) return;
  const hooks = await hookReceiver();
  try {
    const D = await startServer('hooks-same', { WEBHOOKS_ENABLED: '1', ALLOW_PRIVATE_WEBHOOK_URLS: '1', API_RATE_LIMIT_PER_MIN: '1000' });
    const made = await web(D, 'alice', 'POST', '/api/admin/webhooks', { url: `${hooks.url}/hook`, events: ['note.created'] });
    hooks.secrets.add(made.secret);
    const created = async (from) => {
      let last = -1;
      for (let i = 0; i < 40 && hooks.got.length !== last; i++) { last = hooks.got.length; await sleep(300); }
      return hooks.got.slice(from).filter(d => d.event === 'note.created').map(d => d.data.title).sort();
    };
    const snapFile = join(dir, 'alice-same-snapshot.json');
    const first = hooks.got.length;
    await phone('hooks-same', D, `
      await p.setupSignIn('alice');
      await p.NotesNative.createNote({ title: 'Same synced' });
      await p.sync();
      await p.offline(async () => { await p.NotesNative.createNote({ title: 'Same never synced' }); });
      const { exportLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
      (await import('node:fs')).writeFileSync(${JSON.stringify(snapFile)}, JSON.stringify(await exportLocalSnapshot({ includeImages: false })));
      p.done(true);`);
    assert.deepEqual(await created(first), ['Same synced'], 'written on the phone while connected: one');
    const from = hooks.got.length;
    const r = await phone('hooks-same', D, `
      await p.loginSignIn('alice');
      const { importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
      const snap = JSON.parse((await import('node:fs')).readFileSync(${JSON.stringify(snapFile)}, 'utf8'));
      const as = (await importLocalSnapshot(snap)).as;
      await p.sync(); await p.sync(); await p.sync();
      p.done({ as, waiting: await p.waiting() });`);
    assert.deepEqual(r, { as: 'same', waiting: 0 });
    assert.deepEqual(owners(D, 'Same synced'), ['alice'], 'still once');
    assert.deepEqual(owners(D, 'Same never synced'), ['alice'], 'up once');
    assert.deepEqual(await created(from), [], 'the restore sent no note.created');
    const next = hooks.got.length;
    await phone('hooks-same', D, `
      await p.loginSignIn('alice');
      await p.NotesNative.createNote({ title: 'Same written after' });
      await p.sync();
      p.done(true);`);
    assert.deepEqual(await created(next), ['Same written after'], 'a note written after it sends one');
  } finally { await hooks.close(); }
});

test("deleting a note forever on the phone deletes it on the server, quietly, and never brings it back", async (t) => {
  if (skip(t)) return;
  const n = await list('A5 list');
  const r = await phone('a5', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.NotesNative.trashNote(local.id);
    await p.NotesNative.deleteNoteForever(local.id);
    await p.sleep(1100);
    await p.sync(); await p.sync();
    p.done({ waiting: await p.waiting(), dropped: p.dropped });`, { PHONE_DELAY_MS: '40' });
  assert.deepEqual({ ...r, server: noteRow(A, n.id), serverItems: liveItems(A, n.id) }, { waiting: 0, dropped: [], server: { title: 'A5 list', gone: 1 }, serverItems: [] });
});

test("a note that points at another account's note goes up as this account's with its items, and the other account's stays as it was", async (t) => {
  if (skip(t)) return;
  const alices = await web(A, 'alice', 'POST', '/api/notes', { title: 'alice list A6', kind: 'checklist', items: [{ text: 'hers' }] });
  const r = await phone('a6', A, `
    await p.setupSignIn('carol'); await p.sync();
    const mine = await p.offline(() => p.NotesNative.createNote({ title: 'A6 points at alice', kind: 'checklist', items: [{ text: 'tea' }, { text: 'jam' }] }));
    await p.db.run('UPDATE notes SET server_id = ? WHERE id = ?', [${alices.id}, mine.id]);
    await p.sync(); await p.sync(); await p.sync();
    p.done({ waiting: await p.waiting(), items: await p.items(mine.id), copies: (await p.db.query('SELECT COUNT(*) AS n FROM notes WHERE title = ?', ['A6 points at alice'])).values[0].n });`);
  assert.deepEqual(r, { waiting: 0, items: ['jam', 'tea'], copies: 1 });
  const carolsNotes = A.q(`SELECT id FROM notes WHERE title = 'A6 points at alice' AND user_id = (SELECT id FROM users WHERE username = 'carol') AND deleted_at IS NULL`);
  assert.equal(carolsNotes.length, 1);
  assert.deepEqual(liveItems(A, carolsNotes[0].id), ['jam', 'tea']);
  assert.deepEqual({ note: noteRow(A, alices.id), items: liveItems(A, alices.id) }, { note: { title: 'alice list A6', gone: 0 }, items: ['hers'] });
});

test('a note edit older than the delete with an item edit newer than it: the note comes back with both', async (t) => {
  if (skip(t)) return;
  const n = await list('A7 list');
  const r = await phone('a7', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.NotesNative.updateNote(local.id, { title: 'A7 list edited first' });
      await p.sleep(1100);
      await p.net.web(p.S + '/api/notes/${n.id}/forever', { method: 'DELETE', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } });
      await p.sleep(1100);
      const eggs = (await p.NotesNative.getNote(local.id)).items.find(i => i.text === 'eggs');
      await p.NotesNative.updateItem(local.id, eggs.uuid, { text: 'brown eggs' });
    });
    await p.sync(); await p.sync();
    p.done({ shown: (await p.shown()).filter(x => x.startsWith('A7')), items: await p.items(local.id), waiting: await p.waiting(), dropped: p.dropped });`);
  assert.deepEqual({ ...r, server: noteRow(A, n.id), serverItems: liveItems(A, n.id) }, {
    shown: ['A7 list edited first'], items: ['brown eggs', 'milk'], waiting: 0, dropped: [],
    server: { title: 'A7 list edited first', gone: 0 }, serverItems: ['brown eggs', 'milk'],
  });
});

test('a backup taken in local mode after a Disconnect from this account counts as this account\'s', async (t) => {
  if (skip(t)) return;
  await web(A, 'carol', 'POST', '/api/notes', { title: 'B4 from the web', body_md: '' });
  const r = await phone('b4', A, `
    await p.setupSignIn('carol'); await p.sync();
    await p.la.setLocalOwner();
    const { exportLocalSnapshot, importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
    const snap = JSON.parse(JSON.stringify(await exportLocalSnapshot({ includeImages: false })));
    // Connected again as carol (the account check claims the copy).
    const me = await (await fetch(p.S + '/api/auth/me', { headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } })).json();
    await p.la.claimForServer(p.S, me.user.id, { created: me.user.created_at, sameAccount: true });
    const res = await importLocalSnapshot(snap);
    await p.sync(); await p.sync();
    p.done({ as: res.as, waiting: await p.waiting() });`);
  assert.deepEqual(r, { as: 'same', waiting: 0 });
  assert.deepEqual(A.q(`SELECT COUNT(*) AS n FROM notes WHERE title = 'B4 from the web'`), [{ n: 1 }]);
});

// ── Trace chat deleted on the server ───────────────────────────────────
// Trace reads and clears chat on the server; the phone keeps a synced copy
// (which Connect with Upload and Push All send up again). Chat deleted on
// the server (Clear Chat, the trim to the newest messages) has to leave
// that copy, or it stays on the phone and in its backups, and can come
// back. And chat the phone sends up was refused by the server.

const chat = (srv, user, content) => web(srv, user, 'POST', '/api/ai/history', { role: 'user', content });
const chatOn = (srv, user) => srv.q(`SELECT c.content FROM ai_chat_history c JOIN users u ON u.id = c.user_id WHERE u.username = ? ORDER BY c.id`, user).map(r => r.content);

test('chat cleared on the web leaves the phone at the next sync, and only that account\'s', async (t) => {
  if (skip(t)) return;
  for (const m of ['bob asks 1', 'bob asks 2']) await chat(A, 'bob', m);
  await chat(A, 'alice', 'alice asks');
  const first = await phone('chat-bob', A, `
    await p.setupSignIn('bob'); await p.sync();
    p.done((await p.rows('ai_chat_history')).map(r => r.content));`);
  await web(A, 'bob', 'DELETE', '/api/ai/history');
  await chat(A, 'bob', 'bob asks again');
  const after = await phone('chat-bob', A, `
    await p.loginSignIn('bob'); await p.sync();
    p.done((await p.rows('ai_chat_history')).map(r => r.content));`);
  assert.deepEqual(first, ['bob asks 1', 'bob asks 2']);
  assert.deepEqual(after, ['bob asks again'], 'the cleared messages are gone, the new one is there');
  assert.deepEqual(chatOn(A, 'alice'), ['alice asks'], "another account's chat is untouched");
});

test('chat cleared while the phone was disconnected is gone after it connects again', async (t) => {
  if (skip(t)) return;
  await chat(A, 'carol', 'carol asks before');
  const before = await phone('chat-carol', A, `
    await p.setupSignIn('carol'); await p.sync();
    await p.la?.setLocalOwner?.();
    p.platform.setServerUrl(null); p.platform.setAuthToken(null); p.platform.setNativeMode('local');
    p.done((await p.rows('ai_chat_history')).map(r => r.content));`);
  await web(A, 'carol', 'DELETE', '/api/ai/history');
  const after = await phone('chat-carol', A, `
    // Settings > Server > Connect as carol, Upload Phone to Server.
    const tok = JSON.parse(process.env.PHONE_TOKENS)[p.S].carol;
    p.platform.setAuthToken(tok);
    const me = await (await fetch(p.S + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tok } })).json();
    const same = await p.la.cameFromThisAccount(p.S, me.user);
    const { uploadLocalToServer } = await import(p.SRC + 'lib/migrate.js');
    await uploadLocalToServer({ serverUrl: p.S, authToken: tok, keepIds: same });
    await p.la.claimForServer(p.S, me.user.id, { created: me.user.created_at, sameAccount: same });
    localStorage.setItem('note:cachedUser', JSON.stringify(me.user));
    p.platform.setServerUrl(p.S); p.platform.setNativeMode('server');
    await p.sync(); await p.sync();
    p.done({ same, chat: (await p.rows('ai_chat_history')).map(r => r.content) });`);
  assert.deepEqual(before, ['carol asks before']);
  assert.deepEqual(after, { same: true, chat: [] });
  assert.deepEqual(chatOn(A, 'carol'), [], 'and it never went back up');
});

test('Upload to another account takes the chat once; chat cleared before never goes', async (t) => {
  if (skip(t)) return;
  for (const m of ['alice on b asks 1', 'alice on b asks 2']) await chat(B, 'alice', m);
  await phone('chat-move', B, `
    await p.setupSignIn('alice'); await p.sync();
    p.done(null);`);
  await web(B, 'alice', 'DELETE', '/api/ai/history');
  await chat(B, 'alice', 'alice on b keeps');
  const r = await phone('chat-move', B, `
    await p.loginSignIn('alice'); await p.sync();
    const left = (await p.rows('ai_chat_history')).map(r => r.content);
    // Disconnect, then Connect to server A as bob with Upload.
    await p.la?.setLocalOwner?.();
    p.platform.setServerUrl(null); p.platform.setAuthToken(null); p.platform.setNativeMode('local');
    const A = ${JSON.stringify(A.base)};
    const tok = JSON.parse(process.env.PHONE_TOKENS)[A].bob;
    p.platform.setAuthToken(tok);
    const me = await (await fetch(A + '/api/auth/me', { headers: { Authorization: 'Bearer ' + tok } })).json();
    const { uploadLocalToServer } = await import(p.SRC + 'lib/migrate.js');
    await uploadLocalToServer({ serverUrl: A, authToken: tok, keepIds: false });
    await p.la.claimForServer(A, me.user.id, { created: me.user.created_at, sameAccount: false });
    localStorage.setItem('note:cachedUser', JSON.stringify(me.user));
    p.platform.setServerUrl(A); p.platform.setNativeMode('server');
    await p.sync(); await p.sync(); await p.sync();
    p.done({ left, waiting: (await p.rows('ai_chat_history')).filter(r => r.sync_status !== 'synced').length });`);
  assert.deepEqual(r, { left: ['alice on b keeps'], waiting: 0 }, 'it went up and nothing is left waiting');
  assert.deepEqual(chatOn(A, 'bob').filter(c => c.startsWith('alice on b')), ['alice on b keeps'], 'once, and none of the cleared chat');
});

test('a phone can send chat the server already has, and new chat, without an error', async (t) => {
  if (skip(t)) return;
  await chat(B, 'carol', 'carol on b');
  const id = B.q(`SELECT c.id FROM ai_chat_history c JOIN users u ON u.id = c.user_id WHERE u.username = 'carol'`)[0].id;
  const res = await web(B, 'carol', 'POST', '/api/sync/push', { tables: { ai_chat_history: [
    { client_id: 1, server_id: id, role: 'user', content: 'carol on b', updated_at: '2030-01-01 00:00:00' },
    { client_id: 2, server_id: null, role: 'assistant', content: 'carol on b answer', updated_at: '2030-01-01 00:00:00' },
  ] } });
  assert.ok(Array.isArray(res.tables.ai_chat_history), JSON.stringify(res.tables.ai_chat_history));
  assert.deepEqual(res.tables.ai_chat_history.map(r => r.client_id), [1, 2]);
  assert.deepEqual(chatOn(B, 'carol'), ['carol on b', 'carol on b answer']);
});

test('Push All after chat was cleared on the web leaves nothing waiting and brings nothing back', async (t) => {
  if (skip(t)) return;
  for (const m of ['carol push all 1', 'carol push all 2']) await chat(B, 'carol', m);
  const r = await phone('chat-pushall', B, `
    await p.setupSignIn('carol'); await p.sync();
    const had = (await p.rows('ai_chat_history')).filter(r => r.content.startsWith('carol push all')).length;
    await fetch(p.S + '/api/ai/history', { method: 'DELETE', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'X-CSRF-Token': 'test' } });
    // Settings > Server > Push All, before the phone heard of the clear.
    await p.syncMod.pushAllFromDevice();
    await p.sync();
    p.done({ had, rows: (await p.rows('ai_chat_history')).map(r => [r.content, r.sync_status]) });`);
  assert.deepEqual(r, { had: 2, rows: [] });
  assert.deepEqual(chatOn(B, 'carol'), [], 'nothing came back');
});

test('a phone sending chat the server has deleted gets an answer, so it stops sending it', async (t) => {
  if (skip(t)) return;
  await chat(B, 'bob', 'bob gone');
  const id = B.q(`SELECT c.id FROM ai_chat_history c JOIN users u ON u.id = c.user_id WHERE c.content = 'bob gone'`)[0].id;
  await web(B, 'bob', 'DELETE', '/api/ai/history');
  const res = await web(B, 'bob', 'POST', '/api/sync/push', { tables: { ai_chat_history: [
    { client_id: 7, server_id: id, role: 'user', content: 'bob gone', updated_at: '2030-01-01 00:00:00' },
  ] } });
  assert.deepEqual(res.tables.ai_chat_history, [{ client_id: 7 }], 'an app before these answers marks it sent');
  const now = await web(B, 'bob', 'POST', '/api/sync/push', { client_now: new Date().toISOString(), tables: { ai_chat_history: [
    { client_id: 8, server_id: id, role: 'user', content: 'bob gone', updated_at: '2030-01-01 00:00:00' },
  ] } });
  assert.deepEqual(now.tables.ai_chat_history, [{ client_id: 8, deleted: true, reason: 'deleted' }], 'this app drops it');
  assert.deepEqual(chatOn(B, 'bob'), [], 'never made again');
});

test('a backup of this account restored after Clear Chat puts the chat back, once', async (t) => {
  if (skip(t)) return;
  for (const m of ['carol restore 1', 'carol restore 2']) await chat(A, 'carol', m);
  const r = await phone('chat-restore', A, `
    await p.setupSignIn('carol'); await p.sync();
    const { exportLocalSnapshot, importLocalSnapshot } = await import(p.SRC + 'lib/local-backup.js');
    const snap = JSON.parse(JSON.stringify(await exportLocalSnapshot({ includeImages: false })));
    await fetch(p.S + '/api/ai/history', { method: 'DELETE', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken() } });
    await p.sync();
    const afterClear = (await p.rows('ai_chat_history')).filter(r => r.content.startsWith('carol restore')).length;
    await importLocalSnapshot(snap);
    await p.sync(); await p.sync(); await p.sync();
    p.done({ afterClear, phone: (await p.rows('ai_chat_history')).filter(r => r.content.startsWith('carol restore')).map(r => r.content), waiting: await p.waiting() });`);
  assert.deepEqual(r, { afterClear: 0, phone: ['carol restore 1', 'carol restore 2'], waiting: 0 });
  assert.deepEqual(chatOn(A, 'carol').filter(c => c.startsWith('carol restore')), ['carol restore 1', 'carol restore 2'], 'back on the server, once each');
});

test("every pull lists the account's chat as it is now, and only that account's", async (t) => {
  if (skip(t)) return;
  await chat(B, 'bob', 'bob on b');
  const id = B.q(`SELECT c.id FROM ai_chat_history c JOIN users u ON u.id = c.user_id WHERE c.content = 'bob on b'`)[0].id;
  const cursor = (await web(B, 'bob', 'GET', '/api/sync/pull')).now;
  const since = `?since=${encodeURIComponent(cursor)}`;
  assert.deepEqual((await web(B, 'bob', 'GET', '/api/sync/pull' + since)).chat_ids, [id]);
  assert.ok(!(await web(B, 'carol', 'GET', '/api/sync/pull' + since)).chat_ids.includes(id), "not in another account's");
  await web(B, 'bob', 'DELETE', '/api/ai/history');
  assert.deepEqual((await web(B, 'bob', 'GET', '/api/sync/pull' + since)).chat_ids, []);
});

test('one 30s sync loop, stopped while the app is hidden or paused', async (t) => {
  if (skip(t)) return;
  const r = await phone('loop', A, `
    await p.setupSignIn('alice'); await p.sync();
    const docL = {}, appL = {};
    globalThis.document = { hidden: false, visibilityState: 'visible', addEventListener(t, f) { (docL[t] ||= []).push(f); }, removeEventListener() {} };
    const setHidden = h => { document.hidden = h; document.visibilityState = h ? 'hidden' : 'visible'; (docL.visibilitychange || []).forEach(f => f()); };
    const cap = await import('@capacitor/app');
    cap.App.addListener = async (t, f) => { (appL[t] ||= []).push(f); return { remove() {} }; };
    const { startSyncLoop, stopSyncLoop } = p.mod.sync;
    stopSyncLoop(); // the one the app started when it opened, every 30s
    const pulls = () => p.mod.net.sent.filter(x => x.url.startsWith('/api/sync/pull')).length;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const during = async ms => { await sleep(150); const a = pulls(); await sleep(ms); return pulls() - a; };
    startSyncLoop(400); startSyncLoop(400);
    await sleep(50);
    const out = { visible: await during(2000) };
    setHidden(true); out.hidden = await during(2000);
    setHidden(false); out.back = await during(2000);
    (appL.pause || []).forEach(f => f()); out.paused = await during(2000);
    (appL.resume || []).forEach(f => f()); out.resumed = await during(2000);
    stopSyncLoop(); out.stopped = await during(1500);
    p.done(out);`);
  // Every 400ms for 2s: about five pulls from one loop, ten from two.
  for (const k of ['visible', 'back', 'resumed']) assert.ok(r[k] >= 3 && r[k] <= 6, `${k}: ${r[k]} pulls in 2s`);
  assert.deepEqual([r.hidden, r.paused, r.stopped], [0, 0, 0], 'nothing while hidden, paused or stopped');
  // The app has no loop of its own beside it (two synced twice every 30s).
  const app = readFileSync(new URL('../src/App.svelte', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /setInterval\([^)]*fullSync/);
  assert.match(app, /mod\.startSyncLoop\(\)/);
});

test('a sync with nothing new reads little and writes nothing but the pull cursor', async (t) => {
  if (skip(t)) return;
  const r = await phone('idle', A, `
    await p.setupSignIn('alice'); await p.sync(); await p.sync();
    // Sign-in starts work of its own a moment later (the reminders, which
    // read the notes and empty old trash, and a sync of its own); on a slow
    // run it lands in the sync measured below. Measure once the phone has
    // been quiet for a moment: no database calls for 500 ms.
    globalThis.__sqlCalls = [];
    for (let seen = -1, i = 0; i < 60 && seen !== globalThis.__sqlCalls.length; i++) { seen = globalThis.__sqlCalls.length; await p.sleep(500); }
    globalThis.__sqlCalls = [];
    const before = p.mod.net.sent.length;
    await p.sync();
    const calls = globalThis.__sqlCalls; globalThis.__sqlCalls = null;
    p.done({
      calls: calls.length,
      writes: calls.filter(c => c.kind !== 'query' || !/^(SELECT|PRAGMA)/i.test(c.sql)).map(c => c.sql),
      // Reading every attachment's address: the photo check and the pictures pass.
      scans: calls.filter(c => /^SELECT (id, )?(url|preview_url)\b.* FROM note_attachments/.test(c.sql)).map(c => c.sql.slice(0, 90)),
      requests: p.mod.net.sent.slice(before).map(x => x.method + ' ' + x.url.split('?')[0]),
    });`);
  t.diagnostic(`an idle sync: ${r.calls} database calls, requests ${r.requests.join(', ')}`);
  assert.deepEqual(r.requests.filter(x => !/^GET \/api\/(health|sync\/pull)$/.test(x)), []);
  assert.equal(r.writes.length, 1, 'only the pull cursor moves: ' + JSON.stringify(r.writes));
  assert.deepEqual(r.scans, [], 'every attachment read again');
  assert.ok(r.calls <= 20, `an idle sync costs ${r.calls} database calls`);
});

// ── Two edits of one row, field by field (server/lib/field-sync.js) ───

test('an offline edit on the phone keeps a later rename on the web, and the phone shows both', async (t) => {
  if (skip(t)) return;
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F1 plan', body_md: 'draft' });
  const r = await phone('f1', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.NotesNative.updateNote(local.id, { color: 'sky' });
      await p.sleep(1100);
      // Renamed on the web after the phone's edit, before the phone syncs.
      await p.net.web(p.S + '/api/notes/${n.id}', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'F1 plan for May' }) });
      await p.sleep(1100);
      // And the text edited here later still: a later edit of another field.
      await p.NotesNative.updateNote(local.id, { body_md: 'draft two' });
    });
    await p.sync(); await p.sync();
    const row = (await p.rows()).find(x => x.server_id === ${n.id});
    p.done({ title: row.title, body: row.body_md, color: row.color, waiting: await p.waiting() });`);
  assert.deepEqual(r, { title: 'F1 plan for May', body: 'draft two', color: 'sky', waiting: 0 });
  assert.deepEqual(A.q('SELECT title, body_md, color FROM notes WHERE id = ?', n.id), [{ title: 'F1 plan for May', body_md: 'draft two', color: 'sky' }]);
});

test('ticking an item on the phone keeps its wording changed on the web; the phone gets the wording', async (t) => {
  if (skip(t)) return;
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F2 list', kind: 'checklist', items: [{ uuid: 'f2-eggs', text: 'eggs' }] });
  const r = await phone('f2', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.net.web(p.S + '/api/notes/${n.id}/items/f2-eggs', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'a dozen eggs' }) });
      await p.sleep(1100);
      await p.NotesNative.updateItem(local.id, 'f2-eggs', { checked: true });
    });
    await p.sync(); await p.sync();
    const it = (await p.rows('checklist_items')).find(x => x.uuid === 'f2-eggs');
    p.done({ text: it.text, checked: it.checked, waiting: await p.waiting() });`);
  assert.deepEqual(r, { text: 'a dozen eggs', checked: 1, waiting: 0 });
  assert.deepEqual(A.q(`SELECT text, checked FROM checklist_items WHERE uuid = 'f2-eggs'`), [{ text: 'a dozen eggs', checked: 1 }]);
});

test('after the update, notes the phone had from before say what their first edit changed', async (t) => {
  if (skip(t)) return;
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F3 old', body_md: 'before' });
  const r = await phone('f3', A, `
    await p.setupSignIn('carol'); await p.sync();
    // As an app from before left it: synced, no copy of the server's kept.
    await p.db.run('UPDATE notes SET server_base = NULL', []);
    await p.db.run("DELETE FROM sync_meta WHERE key = 'server_bases_done'", []);
    await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.net.web(p.S + '/api/notes/${n.id}', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'F3 renamed' }) });
      await p.sleep(1100);
      await p.NotesNative.updateNote(local.id, { body_md: 'after' });
    });
    await p.sync(); await p.sync();
    const row = (await p.rows()).find(x => x.server_id === ${n.id});
    p.done({ title: row.title, body: row.body_md });`);
  assert.deepEqual(r, { title: 'F3 renamed', body: 'after' });
  assert.deepEqual(A.q('SELECT title, body_md FROM notes WHERE id = ?', n.id), [{ title: 'F3 renamed', body_md: 'after' }]);
});

test("a title changed offline before a later rename on the web, then the text changed: the web's title stays", async (t) => {
  if (skip(t)) return;
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F4 plan', body_md: 'one' });
  const r = await phone('f4', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      await p.NotesNative.updateNote(local.id, { title: 'F4 phone title' });
      await p.sleep(1100);
      await p.net.web(p.S + '/api/notes/${n.id}', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'F4 web title' }) });
      await p.sleep(1100);
      await p.NotesNative.updateNote(local.id, { body_md: 'one, two' });
    });
    await p.sync(); await p.sync();
    const row = (await p.rows()).find(x => x.server_id === ${n.id});
    const left = (await p.db.query('SELECT COUNT(*) AS n FROM edit_times', [])).values[0].n;
    p.done({ title: row.title, body: row.body_md, left });`);
  assert.deepEqual(r, { title: 'F4 web title', body: 'one, two', left: 0 });
});

test('an edit undone while its push is out still goes up (it differs from what went up)', async (t) => {
  if (skip(t)) return;
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F5 note', body_md: 'A' });
  const r = await phone('f5undo', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.sleep(1100);
    await p.NotesNative.updateNote(local.id, { body_md: 'Ax' });
    // Undone while the push that carries 'Ax' is out.
    let hook = async () => { await p.sleep(1100); await p.NotesNative.updateNote(local.id, { body_md: 'A' }); };
    const f0 = globalThis.fetch;
    globalThis.fetch = async (u, i) => { const res = await f0(u, i); if (hook && String(u).includes('/api/sync/push')) { const h = hook; hook = null; await h(); } return res; };
    await p.sync(); await p.sleep(1100); await p.sync(); await p.sync();
    const row = (await p.rows()).find(x => x.server_id === ${n.id});
    p.done({ phone: row.body_md });`);
  const server = A.q('SELECT body_md FROM notes WHERE id = ?', n.id)[0].body_md;
  assert.deepEqual({ phone: r.phone, server }, { phone: 'A', server: 'A' });
});

// A note changed offline before the update and still waiting (no copy of
// the server's kept) went up whole at the time of the next change made
// after the update: the earlier change's copy then put back a rename made
// elsewhere in between. Each field now goes with its own time.
test('a note changed before the update and again after keeps each change its own time', async (t) => {
  if (skip(t)) return;
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F6 plan', body_md: 'one', color: null });
  const r = await phone('f6mixed', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    await p.offline(async () => {
      // Changed by the app before the update: waiting, nothing kept.
      await p.NotesNative.updateNote(local.id, { color: 'sky' });
      await p.db.run('UPDATE notes SET server_base = NULL', []);
      await p.db.run('DELETE FROM edit_times', []);
      await p.sleep(2100);
      await p.net.web(p.S + '/api/notes/${n.id}', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'F6 plan for June' }) });
      await p.sleep(2100);
      // Changed again after the update.
      await p.NotesNative.updateNote(local.id, { body_md: 'one, two' });
    });
    await p.sync(); await p.sync();
    const row = (await p.rows()).find(x => x.server_id === ${n.id});
    p.done({ title: row.title, body: row.body_md, color: row.color });`);
  const want = { title: 'F6 plan for June', body: 'one, two', color: 'sky' };
  assert.deepEqual(A.q('SELECT title, body_md AS body, color FROM notes WHERE id = ?', n.id)[0], want);
  assert.deepEqual(r, want);
});

// Closing the editor on the phone renamed the [[links]] by writing the
// editor's title again: a rename that came down from the server since the
// editor's last save was put back, and went up as the newest edit.
test("closing the editor on the phone after a rename came down keeps that rename, and links follow it", async (t) => {
  if (skip(t)) return;
  const home = await web(A, 'carol', 'POST', '/api/notes', { title: 'F7 home', body_md: 'see [[F7 old]]' });
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F7 old', body_md: 'x' });
  const r = await phone('f7close', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    // The editor's autosave renames it here.
    await p.NotesNative.updateNote(local.id, { title: 'F7 phone', rename_links: false });
    await p.sync();
    await p.sleep(1100);
    // Renamed on the web, and pulled.
    await p.net.web(p.S + '/api/notes/${n.id}', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'F7 web', rename_links: false }) });
    await p.sleep(1100);
    await p.sync();
    // The editor closes, with the title it last saved.
    await p.NotesNative.updateNote(local.id, { title: 'F7 phone', rename_links_from: 'F7 old', links_only: true });
    await p.sync(); await p.sync();
    const rows = await p.rows();
    p.done({ title: rows.find(x => x.server_id === ${n.id}).title, home: rows.find(x => x.server_id === ${home.id}).body_md });`);
  assert.deepEqual(r, { title: 'F7 web', home: 'see [[F7 web]]' });
  assert.deepEqual(A.q('SELECT title FROM notes WHERE id = ?', n.id), [{ title: 'F7 web' }]);
  assert.deepEqual(A.q('SELECT body_md FROM notes WHERE id = ?', home.id), [{ body_md: 'see [[F7 web]]' }]);
});

// A label put on a note from a list shown before a pull took off the label
// the pull brought (the whole set was written). Only what changed changes.
test('a label put on from a list shown before a pull keeps the label the pull brought', async (t) => {
  if (skip(t)) return;
  const la = await web(A, 'carol', 'POST', '/api/labels', { name: 'F8 a' });
  const lb = await web(A, 'carol', 'POST', '/api/labels', { name: 'F8 b' });
  const lc = await web(A, 'carol', 'POST', '/api/labels', { name: 'F8 c' });
  const n = await web(A, 'carol', 'POST', '/api/notes', { title: 'F8 note', body_md: 'x', labels: [la.id] });
  const r = await phone('f8labels', A, `
    await p.setupSignIn('carol'); await p.sync();
    const local = (await p.rows()).find(x => x.server_id === ${n.id});
    const lid = async sid => (await p.rows('labels')).find(x => x.server_id === sid).id;
    const shown = [await lid(${la.id})];
    // Put on elsewhere, and pulled while the list was open.
    await p.net.web(p.S + '/api/notes/${n.id}', { method: 'PATCH', headers: { Authorization: 'Bearer ' + p.platform.getAuthToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ labels: [${la.id}, ${lb.id}] }) });
    await p.sleep(1100);
    await p.sync();
    await p.NotesNative.updateNote(local.id, { labels: [...shown, await lid(${lc.id})], labels_from: shown });
    await p.sync(); await p.sync();
    p.done();`);
  void r;
  const on = A.q(`SELECT label_id FROM note_labels WHERE note_id = ? AND deleted_at IS NULL ORDER BY label_id`, n.id).map(x => x.label_id);
  assert.deepEqual(on, [la.id, lb.id, lc.id].sort((x, y) => x - y));
});
