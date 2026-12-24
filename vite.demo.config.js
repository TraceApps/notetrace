/**
 * The browser demo: `npm run build:demo` writes it to dist-demo/, a folder of
 * plain files any static host can serve. Same app as vite.config.js builds,
 * started from demo/main.js, with the on-device database behind it and no
 * service worker.
 */
import path from 'node:path';
import fs from 'node:fs';
import { VitePWA } from 'vite-plugin-pwa';
import base from './vite.config.js';

const demo = file => path.resolve('demo', file);
const src = file => path.resolve('src', file);

// Which of the app's own imports the demo answers itself: [file asked for,
// the files it is swapped in (all when left out), what they get].
const SWAPS = [
  ['lib/platform.js', ['lib/api.js', 'lib/db-native.js'], 'platform-local.js'],
  ['lib/api-native.js', ['lib/api.js'], 'api-local.js'],
  ['lib/hidden-settings.js', null, 'hidden-settings.js'],
];

const demoSwaps = {
  name: 'notetrace-demo',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id === '@capacitor-community/sqlite') return demo('sqlite.js');
    if (!importer || !id.startsWith('.')) return null;
    const from = importer.split('?')[0];
    const wanted = path.resolve(path.dirname(from), id);
    const swap = SWAPS.find(([file, only]) => wanted === src(file) && (!only || only.some(f => from === src(f))));
    return swap ? demo(swap[2]) : null;
  },
  transformIndexHtml: {
    order: 'pre',
    handler: html => ({
      html: html.replace('/src/main.js', '/demo/main.js').replace('<title>NoteTrace</title>', '<title>NoteTrace Demo</title>'),
      tags: [{ tag: 'script', children: fs.readFileSync(demo('storage.js'), 'utf8'), injectTo: 'head-prepend' }],
    }),
  },
};

export default {
  ...base,
  plugins: [
    demoSwaps,
    ...base.plugins.flat(Infinity).filter(p => !String(p?.name).startsWith('vite-plugin-pwa')),
    VitePWA({ disable: true }),
  ],
  build: { ...base.build, outDir: 'dist-demo', target: 'es2022' },
};
