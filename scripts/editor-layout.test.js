/**
 * Static-analysis tests for the note editor's scrolling layout. Pure text
 * checks, so they run without a browser.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const editor = readFileSync(new URL('../src/components/notes/NoteEditor.svelte', import.meta.url), 'utf8');

test('the editor scroller is a flex column that scrolls', () => {
  const rule = editor.match(/\.editor-scroll \{[^}]*\}/s)?.[0] || '';
  for (const prop of ['display: flex', 'flex-direction: column', 'overflow-y: auto']) {
    assert.ok(rule.includes(prop), `.editor-scroll should set ${prop}`);
  }
});

test('editor scroller children never shrink below their content (#8)', () => {
  // Without this, a note taller than the panel squeezes the editor's own
  // box, its text spills out, and the labels, reminder, share and backlink
  // rows that follow are drawn over the middle of the note.
  assert.match(editor, /\.editor-scroll > :global\(\*\) \{ flex-shrink: 0; \}/);
});

test('on a phone the toolbar sits below the scroller, not over it', () => {
  // Floating over the scroller, it covered the line being typed: the editor
  // counts a line as in view anywhere inside the scroller.
  const rule = editor.match(/\.narrow \.editor-bar \{[^}]*\}/s)?.[0] || '';
  assert.ok(rule && !/position:\s*(fixed|absolute|sticky)/.test(rule), rule);
  assert.match(rule, /margin-bottom: var\(--kb, 0px\)/);
});

test('a short dialog scrolls the title and note together, above the action bar', () => {
  // In a landscape WebView the title and bar alone could exceed the space above the keyboard.
  const fields = editor.match(/<div class="editor-fields">.*?<\/div>\s*<\/div>\s*\{#if !inline \|\| readOnly\}/s)?.[0] || '';
  assert.ok(fields.includes('class="editor-top"'));
  assert.ok(fields.includes('class="editor-scroll"'));
  assert.ok(!fields.includes('class="editor-bar"'));

  const short = editor.match(/@media \(max-height: 320px\) \{.*?\n  \}/s)?.[0] || '';
  assert.match(short, /\.editor-panel:not\(\.inline\) \{[^}]*max-height: 100%/);
  assert.match(short, /\.editor-fields \{[^}]*display: block; overflow-y: auto/);
});
