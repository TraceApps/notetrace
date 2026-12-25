/**
 * Entry point of the browser demo (vite.demo.config.js): NoteTrace with no
 * server, on sample notes. Sets that up, then starts the app as usual.
 */
import { installDemoServer } from './server.js';
import { showDemoBar } from './bar.js';
import { APP_VERSION } from '../src/lib/version.js';

installDemoServer(window.__NOTE_CONFIG__?.basePath || '');
showDemoBar();

// A newer demo starts over, so its samples and its database match it.
const SEEDED = 'demo:seeded';
if (localStorage.getItem(SEEDED) !== APP_VERSION) {
  const { forgetDatabase } = await import('./sqlite.js');
  await forgetDatabase('notetrace_local');
  localStorage.clear();
  const { seed } = await import('./seed.js');
  await seed();
  localStorage.setItem(SEEDED, APP_VERSION);
} else {
  const { dbInit } = await import('../src/lib/db-native.js');
  await dbInit();
}

await import('../src/main.js');
