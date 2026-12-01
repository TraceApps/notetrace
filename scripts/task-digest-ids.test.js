/**
 * Tasks Due digests use the ids TASK_DIGEST_ID_BASE down through
 * DIGEST_DAYS - 1 below it (note-reminders.js). The Android side keeps its
 * own copy of that range to tell a digest from a missing note id, and drops
 * anything outside it, so the two have to stay the same (TraceApps/notetrace#46).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the Android app accepts exactly the ids the app gives Tasks Due digests', () => {
  const js = read('../src/lib/note-reminders.js');
  const java = read('../android/app/src/main/java/com/notetrace/app/NoteReminderScheduler.java');
  const num = (src, re) => Number(src.match(re)?.[1]);
  assert.equal(num(java, /TASK_DIGEST_ID_BASE = (-?\d+);/), num(js, /export const TASK_DIGEST_ID_BASE = (-?\d+);/));
  assert.equal(num(java, /DIGEST_DAYS = (\d+);/), num(js, /const DIGEST_DAYS = (\d+);/));
  assert.ok(Number.isFinite(num(js, /const DIGEST_DAYS = (\d+);/)), 'both values were found');
});
