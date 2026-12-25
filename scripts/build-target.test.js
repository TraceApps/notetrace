/**
 * What the build may not change on its own (Vite 8 did both).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);

test('the oldest browsers and WebViews supported are set here, not by Vite', () => {
  const config = readFileSync(new URL('vite.config.js', root), 'utf8');
  assert.match(config, /target: \['chrome107', 'edge107', 'firefox104', 'safari16'\]/);
});

test('a -webkit- style comes before the standard one', () => {
  // The other way round, minifying keeps only the -webkit- one, and every
  // browser but Safari loses the style (blurred backgrounds, in Vite 8).
  const late = /(?<![\w-])([a-z-]+)\s*:[^;{}]+;\s*-webkit-\1\s*:/g;
  const found = [];
  for (const dir of ['src', 'demo']) {
    for (const f of readdirSync(new URL(`${dir}/`, root), { recursive: true })) {
      if (!/\.(svelte|css|js)$/.test(f)) continue;
      // Kept identical in every Trace app; it only has user-select, which survives either way.
      if (f.startsWith('components/two-step/')) continue;
      for (const m of readFileSync(new URL(`${dir}/${f}`, root), 'utf8').matchAll(late)) found.push(`${dir}/${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(found, []);
});

test('PDF.js comes from its legacy build', () => {
  // build/ calls methods such as Uint8Array.toHex, which Android WebView 124 and older Safari lack.
  const text = readFileSync('src/lib/pdf.js', 'utf8');
  const imports = [...text.matchAll(/import\('(pdfjs-dist\/[^']+)'\)/g)].map(m => m[1]);
  assert.equal(imports.length, 2);
  for (const from of imports) assert.match(from, /^pdfjs-dist\/legacy\/build\//);
});
