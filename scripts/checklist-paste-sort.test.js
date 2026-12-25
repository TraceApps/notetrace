/**
 * Pasting a list into a checklist, and sorting one A to Z.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linesToItems } from '../server/lib/checklist-lines.js';
import { PASTE_MAX_LINES, pasteAsItems, positionsBetween, sortItemsAZ, withOrder } from '../src/lib/checklist-edit.js';
import { applyOps } from '../src/lib/offline-edits.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const texts = (l) => l.map(i => i.text);

test('each line is an item, without its bullet or number', () => {
  assert.deepEqual(texts(linesToItems('- milk\r\n* eggs\n\n  • bread\n1. tea\n2) jam\nplain')), ['milk', 'eggs', 'bread', 'tea', 'jam', 'plain']);
  assert.deepEqual(linesToItems('- [x] done\n- [ ] open\n~~struck~~').map(i => i.checked), [true, false, true]);
});

test('text that only looks like a bullet or number stays', () => {
  assert.deepEqual(texts(linesToItems('-5 degrees\n2.5 kg flour\n3 onions\n*bold*')), ['-5 degrees', '2.5 kg flour', '3 onions', '*bold*']);
});

test('one line, or a whole document, pastes the usual way', () => {
  assert.equal(pasteAsItems('just milk\n'), null);
  assert.equal(pasteAsItems(''), null);
  assert.equal(pasteAsItems('x\n'.repeat(PASTE_MAX_LINES + 1)), null);
  assert.equal(pasteAsItems('x\n'.repeat(PASTE_MAX_LINES)).length, PASTE_MAX_LINES);
});

test('text around the cursor stays with the first and last line', () => {
  assert.deepEqual(texts(pasteAsItems('a\nb\nc', 'Buy ', ' today')), ['Buy a', 'b', 'c today']);
  assert.deepEqual(texts(pasteAsItems(' a\nb ', 'Buy', 'now')), ['Buy a', 'b now'], 'the space it was pasted with stays');
  const joined = pasteAsItems('- [x] a\n- [x] b', 'Buy ', ' today');
  assert.deepEqual(joined.map(i => i.checked), [false, false], 'a tick never lands on words that were already there');
});

test('pasted items fit between their neighbors, in order', () => {
  assert.deepEqual(positionsBetween(1, 2, 3), [1.25, 1.5, 1.75]);
  assert.deepEqual(positionsBetween(4, undefined, 2), [5, 6]);
});

test('a paste in the middle keeps its order in the offline queue too', () => {
  const note = { id: 1, items: [{ uuid: 'a', text: 'a', position: 1 }, { uuid: 'z', text: 'z', position: 2 }] };
  const at = positionsBetween(1, 2, 3);
  const ops = ['b', 'c', 'd'].map((u, i) => ({ type: 'addItem', id: 1, item: { uuid: u, text: u, position: at[i] }, at: Date.now() + i }));
  const n = [...applyOps([note], ops).values()][0];
  assert.equal(n.items.map(i => i.uuid).join(''), 'abcdz');
});

test('A to Z: case and accents aside, 2 before 10, empty ones last', () => {
  const sorted = sortItemsAZ(['', 'item 10', 'banana', 'Élan', 'Apple', 'item 2', 'egg'].map(text => ({ text })));
  assert.deepEqual(texts(sorted), ['Apple', 'banana', 'egg', 'Élan', 'item 2', 'item 10', '']);
});

test('an order given back leaves an item added since where it is', () => {
  const list = [{ uuid: 'a', position: 1 }, { uuid: 'b', position: 2 }, { uuid: 'new', position: 3 }];
  assert.equal(withOrder(list, ['b', 'a']).map(i => i.uuid).join(), 'b,a,new');
});

test('one rule for lines everywhere, and one undo for a paste or a sort', () => {
  const note = read('../src/components/notes/NoteEditor.svelte');
  for (const f of ['../server/lib/notes.js', '../src/lib/notes-native.js']) assert.match(read(f), /linesToItems\(row\.body_md\)/);
  assert.match(note, /linesToItems\(body\)/);
  assert.match(note, /showUndo\(\$_\('notes\.undo_paste'/);
  assert.match(note, /showUndo\(\$_\('notes\.undo_sort'/);
  assert.match(note, /kind === 'checklist' && !contentLocked && items\.length > 1/, 'not offered on a list that can\'t be edited');
});
