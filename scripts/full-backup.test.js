/**
 * A server's Full Backup, made and restored for real: everything comes back
 * under its own ids into a server that has other data, twice the same as
 * once, with accounts and without; a file that isn't a whole NoteTrace
 * backup is refused and changes nothing.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { app, server, serverRequire, skip } from './fixtures/app-and-server.mjs';

// Tables a backup leaves out (scripts/backup-coverage.test.js says why), and
// search's own copies.
const LEFT_OUT = /^(sqlite_|notes_fts|oauth_state|password_reset_tokens|notification_log|link_previews|api_idempotency|oidc_link_grants|ended_sessions)/;
const dump = (srv) => srv.sql((d) => Object.fromEntries(d.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all()
  .filter((t) => !LEFT_OUT.test(t.name) && !/fts/.test(t.name))
  .map(({ name }) => [name, d.prepare(`SELECT * FROM ${name}`).all()
    // When a row last went out to devices (synced_at, and a chat row's own time) is stamped again.
    .map(({ synced_at, ...r }) => JSON.stringify(name === 'ai_chat_history' ? { ...r, updated_at: 0 } : r)).sort()])));

const headers = (srv) => (srv.tok.admin ? { Authorization: `Bearer ${srv.tok.admin}` } : {});
const make = async (srv) => readFileSync(join(srv.dir, 'uploads', 'backups', (await srv.call(srv.tok.admin ? 'admin' : null, 'POST', '/api/full-backup')).filename));
async function restore(srv, bytes) {
  const form = new FormData();
  form.append('backup', new Blob([bytes], { type: 'application/zip' }), 'b.zip');
  const r = await fetch(srv.base + '/api/full-backup/upload-restore', { method: 'POST', headers: headers(srv), body: form });
  return { status: r.status, ...(await r.json()) };
}
function edit(bytes, fn) {
  const zip = new (serverRequire('adm-zip'))(bytes);
  const data = JSON.parse(zip.readAsText('database.json'));
  fn(data, zip);
  zip.updateFile('database.json', Buffer.from(JSON.stringify(data)));
  return zip.toBuffer();
}

// Two rows of every table that is backed up, every column filled.
const fill = (srv, users) => srv.sql((d) => {
  d.pragma('foreign_keys = OFF');
  const tables = Object.keys(dump(srv)).filter((t) => t !== 'users' && (users || !['user_settings', 'api_tokens', 'webhooks', 'user_oidc_links', 'invite_tokens', 'user_two_step', 'user_two_step_recovery', 'user_email_changes', 'note_members'].includes(t)));
  for (const t of tables) {
    const cols = d.prepare(`PRAGMA table_info(${t})`).all();
    for (const n of [1, 2]) {
      d.prepare(`INSERT OR REPLACE INTO ${t} (${cols.map((c) => c.name)}) VALUES (${cols.map(() => '?')})`).run(cols.map((c) => {
        if (/^(user_id|created_by|added_by)$/.test(c.name)) return users ? srv.ids[n === 1 ? 'ann' : 'ben'] : null;
        if (c.name === 'deleted_at' || c.name === 'field_times') return null;
        if (/INT|REAL/i.test(c.type)) return n;
        return /_at$/.test(c.name) ? `2026-01-0${n} 00:00:00` : `${c.name}${n}`;
      }));
    }
  }
  d.prepare(`DELETE FROM app_config WHERE key LIKE 'key%'`).run();
  return tables.length;
});

for (const accounts of [true, false]) {
  test(`everything comes back into a server with other data, ${accounts ? 'with accounts' : 'without accounts'}`, { skip }, async () => {
    const [a, b] = [await server(accounts), await server(accounts)];
    try {
      assert.ok(fill(a, accounts) > (accounts ? 12 : 6));
      writeFileSync(join(a.dir, 'uploads', 'pic.jpg'), 'picture');
      const had = dump(a);
      const bytes = await make(a);
      // The other server's own notes have the same ids.
      await app({ web: true, srv: b, who: accounts ? 'ben' : null }, `for (let i = 0; i < 4; i++) { const l = await NoteApi.createLabel({ name: 'Other ' + i }); await NoteApi.createNote({ title: 'Other ' + i, kind: 'checklist', items: [{ text: 'x' }], labels: [l.id] }); } done();`);
      for (const time of ['once', 'twice']) {
        assert.equal((await restore(b, bytes)).ok, true);
        const now = dump(b);
        for (const t of Object.keys(had)) {
          // What was here and isn't in the backup stays only as deleted, for the devices that hold it.
          const alive = now[t].filter((r) => !(JSON.parse(r).deleted_at && !had[t].includes(r)));
          if (t === 'app_config') { for (const r of had[t]) assert.ok(alive.includes(r), `${time}: app_config ${r}`); continue; }
          assert.deepEqual(alive, had[t], `${time}: ${t}`);
        }
      }
      assert.equal(readFileSync(join(b.dir, 'uploads', 'pic.jpg'), 'utf8'), 'picture');
    } finally { await a.close(); await b.close(); }
  });
}

test('what is not a whole NoteTrace backup changes nothing and says why', { skip }, async () => {
  const s = await server(true);
  try {
    await app({ web: true, srv: s, who: 'ann' }, `await NoteApi.createNote({ title: 'Keep me' }); await NoteApi.createNote({ title: 'Me too' }); done();`);
    const bytes = await make(s);
    const had = JSON.stringify(dump(s));
    const refused = async (b) => {
      const r = await restore(s, b);
      assert.equal(JSON.stringify(dump(s)), had, `unchanged after: ${r.error}`);
      return [r.status, r.error];
    };
    // Another Trace app's backup: users, none of the rest.
    const [status, error] = await refused(edit(bytes, (d) => { for (const k of Object.keys(d)) if (k !== 'users') delete d[k]; d.recipes = []; }));
    assert.equal(status, 400);
    assert.match(error, /NoteTrace backup/);
    // A bad file path was found only after the data was replaced.
    const evil = edit(bytes, (d, zip) => { d.notes[0].title = 'Replaced'; zip.addFile('images/ok.jpg', Buffer.from('x')); zip.addFile('images/x..y/z.jpg', Buffer.from('x')); });
    assert.match((await refused(evil))[1], /unsafe path/i);
    assert.equal(existsSync(join(s.dir, 'uploads', 'ok.jpg')), false);
    // A row that can't be stored is left out, and said; the rest comes back.
    const part = await restore(s, edit(bytes, (d) => { d.notes[1].title = null; }));
    assert.equal(part.status, 200);
    assert.equal(part.leftOut, 1);
    assert.equal(dump(s).notes.length, 1);
    // With what belongs to it, which alone would stop the whole restore.
    const item = await restore(s, edit(bytes, (d) => { d.notes[1].title = null; d.checklist_items = [{ id: 1, note_id: d.notes[1].id, text: 'x', position: 0 }]; }));
    assert.deepEqual([item.status, item.leftOut, dump(s).notes.length, dump(s).checklist_items.length], [200, 2, 1, 0]);
  } finally { await s.close(); }
});

test('sign-in providers from an older backup come back with their links', { skip }, async () => {
  const s = await server(true);
  try {
    s.sql((d) => {
      d.prepare(`INSERT INTO oidc_providers (id, issuer_url, client_id) VALUES (1, 'https://id.example', 'c')`).run();
      d.prepare(`INSERT INTO user_oidc_links (user_id, oidc_provider_id, oidc_sub) VALUES (?, 1, 'sub')`).run(s.ids.ann);
    });
    // Before this column was there.
    const old = edit(await make(s), (d) => { for (const p of d.oidc_providers) delete p.userinfo_signed_response_alg; });
    assert.equal((await restore(s, old)).error, undefined);
    assert.deepEqual(s.sql((d) => ['oidc_providers', 'user_oidc_links'].map((t) => d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n)), [1, 1]);
  } finally { await s.close(); }
});
