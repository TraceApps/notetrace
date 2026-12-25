/**
 * Pasting a picture without clicking into a note first (#49). With no note
 * open it starts a note with it; with one open it goes into that note, though
 * opening a note leaves focus on its card. Whatever is in front (dialogs,
 * menus, Trace) and text fields keep their own pastes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pastedImage } from '../src/lib/paste-image.js';
import { pasteIsForPage } from '../src/lib/paste-target.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const page = read('../src/routes/Notes.svelte');
const editor = read('../src/components/notes/NoteEditor.svelte');
const fnOf = (src, name) => {
  const at = src.indexOf(`function ${name}(e) {`);
  assert.ok(at >= 0, name);
  return src.slice(at, src.indexOf('\n  }\n', at) + 4);
};
const isImageFile = f => !!f?.type?.startsWith('image/');
const png = { type: 'image/png', name: 'image.png' };

test('who a paste on the page is for', (t) => {
  let front = [];
  globalThis.document = { querySelectorAll: () => front };
  t.after(() => { delete globalThis.document; });
  const on = (inside = '') => ({ target: { closest: sel => (inside && sel.split(', ').includes(inside) ? {} : null) } });
  assert.equal(pasteIsForPage(on()), true);
  assert.equal(pasteIsForPage({ ...on(), defaultPrevented: true }), false);
  for (const inside of ['input', 'textarea', '[contenteditable="true"]', '.editor-panel']) assert.equal(pasteIsForPage(on(inside)), false, inside);
  const own = {};
  front = [own];
  assert.equal(pasteIsForPage(on(), own), true, 'the open note itself');
  assert.equal(pasteIsForPage(on()), false);
  front = [own, {}];
  assert.equal(pasteIsForPage(on(), own), false, 'something in front of it');
});

test('everything that can be in front is recognised by the markup it really has', () => {
  const lib = read('../src/lib/paste-target.js');
  for (const sel of ['[aria-modal="true"]', '.dialog-backdrop', '.pop-backdrop', '.as-backdrop', 'body > .panel']) assert.ok(lib.includes(sel), sel);
  assert.match(read('../src/components/ui/Dialog.svelte'), /class="dialog-backdrop/);
  assert.match(read('../src/components/ai/Trace.svelte'), /<div class="panel" use:portal/);
  assert.match(editor, /<div bind:this=\{panelEl\} class="editor-panel"/);
});

test('the notes page: a copied picture starts a note, the rest pastes as before', () => {
  const paste = ({ files = [png], text = '', canCapture = true, editing = null, pane = null, forPage = true } = {}) => {
    const made = [];
    let prevented = false;
    const fn = new Function('pastedImage', 'isImageFile', 'pasteIsForPage', 'canCapture', 'editing', 'pane', 'newNoteWithImages', `${fnOf(page, 'onPagePaste')} return onPagePaste;`)(
      pastedImage, isImageFile, () => forPage, canCapture, editing, pane, f => made.push(f));
    fn({ clipboardData: { files, getData: k => (k === 'text/plain' ? text : '') }, preventDefault() { prevented = true; } });
    return { made, prevented };
  };
  const nothing = { made: [], prevented: false };
  const jpg = { type: 'image/jpeg', name: 'b.jpg' };
  assert.deepEqual(paste(), { made: [[png]], prevented: true });
  assert.deepEqual(paste({ files: [png, jpg] }).made, [[png, jpg]], 'several come along together');
  for (const o of [{ files: [], text: 'hello' }, { text: '12\t34' }, { files: [{ type: 'application/pdf' }] },
    { editing: {} }, { pane: {} }, { forPage: false }, { canCapture: false }]) assert.deepEqual(paste(o), nothing, JSON.stringify(o));
});

test('the open note: takes a paste meant for the page, unless it is closing or waits for Keep', () => {
  const taken = ({ closing = false, leaving = false, linkDraft = false, forPage = true } = {}) => {
    let n = 0;
    new Function('closing', 'closer', 'linkDraft', 'panelEl', 'pasteIsForPage', 'onPaste', `${fnOf(editor, 'onStrayPaste')} return onStrayPaste;`)(
      closing, { leaving }, linkDraft, {}, () => forPage, () => n++)({});
    return n;
  };
  assert.equal(taken(), 1);
  for (const o of [{ closing: true }, { leaving: true }, { linkDraft: true }, { forPage: false }]) assert.equal(taken(o), 0, JSON.stringify(o));
});

test('both listen while they are shown', () => {
  for (const [src, name] of [[page, 'onPagePaste'], [editor, 'onStrayPaste']]) {
    assert.ok(src.includes(`window.addEventListener('paste', ${name})`) && src.includes(`window.removeEventListener('paste', ${name})`), name);
  }
});
