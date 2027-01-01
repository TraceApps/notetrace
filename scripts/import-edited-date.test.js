/**
 * An import adds a note's pictures, files and recordings after the note
 * itself. The note must keep the edited date it came with, on a server and
 * in the phone's own database, while a picture added by hand still moves it.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { server, skip } from './backup-server.mjs';

const MEMO = { title: 'Old memo', body_md: 'x', created_at: '2024-01-02 03:04:05', updated_at: '2024-02-03 04:05:06', files: ['a.png'] };

// The app's own code, without a server or signed in to one.
function onPhone(base, token) {
  const r = spawnSync(process.execPath, ['--import', './scripts/fixtures/android-sync/register.mjs', '--input-type=module', '-e', `
    const [base, token] = ${JSON.stringify([base, token])};
    const { setServerUrl, setAuthToken } = await import('./src/lib/platform.js');
    if (base) { await setServerUrl(base); await setAuthToken(token); }
    const { dbInit } = await import('./src/lib/db-native.js');
    await dbInit();
    const { NoteApi } = await import('./src/lib/api.js');
    const pic = (name) => [{ url: '/uploads/' + name, mime: 'image/png' }];
    const { ids: [id] } = await NoteApi.importNotes([${JSON.stringify(MEMO)}]);
    const imported = await NoteApi.importAddAttachments(id, pic('a.png'));
    const add = base ? NoteApi.post('/api/notes/' + id + '/attachments', { attachments: pic('b.png') }) : NoteApi.addAttachments(id, pic('b.png'));
    const byHand = await add;
    console.log('RESULT ' + JSON.stringify([imported, byHand].map(n => ({ files: n.attachments.length, edited: n.updated_at.replace('T', ' ').slice(0, 19) }))));
    process.exit(0);
  `], { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').find(l => l.startsWith('RESULT '));
  if (!line) throw new Error(`run failed:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(line.slice(7));
}

function check([imported, byHand]) {
  assert.deepEqual(imported, { files: 1, edited: MEMO.updated_at });
  assert.equal(byHand.files, 2);
  assert.notEqual(byHand.edited, MEMO.updated_at, 'added by hand');
}

test("files an import adds leave the note's edited date alone on a server", { skip }, async () => {
  const s = server();
  try {
    await s.setup();
    check(onPhone(s.base, s.tok.writer));
  } finally { await s.close(); }
});

test("files an import adds leave the note's edited date alone on a phone without a server", { skip }, () => {
  check(onPhone());
});
