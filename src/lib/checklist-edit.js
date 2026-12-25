/**
 * checklist-edit.js: what pasting a list and sorting do to a checklist.
 * Pure, and tested; ChecklistEditor and NoteEditor put it on screen.
 */
import { linesToItems } from '../../server/lib/checklist-lines.js';

/** More lines than this is a document, not a list: it pastes as plain text. */
export const PASTE_MAX_LINES = 500;

/**
 * A pasted text as items, going in where the cursor is: what was before it
 * stays in front of the first line, and what was after it follows the last.
 * Null when it isn't a list (one line, or far too many), so the browser
 * pastes it the usual way.
 */
export function pasteAsItems(pasted, before = '', after = '') {
  const lines = linesToItems(pasted);
  if (lines.length < 2 || lines.length > PASTE_MAX_LINES) return null;
  const first = lines[0], last = lines[lines.length - 1];
  // Joined onto something already there, a line is part of that open item,
  // and keeps the space it was pasted with.
  if (before.trim()) { first.text = before + (/^[ \t]/.test(pasted) ? ' ' : '') + first.text; first.checked = false; }
  if (after.trim()) { last.text += (/[ \t]$/.test(pasted) ? ' ' : '') + after; last.checked = false; }
  return lines;
}

/** `count` positions after `before`, all ahead of `next` when something follows. */
export function positionsBetween(before, next, count) {
  const step = next != null && next > before ? (next - before) / (count + 1) : next != null ? 0 : 1;
  return Array.from({ length: count }, (_, i) => before + step * (i + 1));
}

const byText = (a, b) => String(a.text).trim().localeCompare(String(b.text).trim(), undefined, { sensitivity: 'base', numeric: true });

/** Items A to Z (2 before 10, case and accents aside), empty ones last. */
export function sortItemsAZ(items) {
  const blank = i => !String(i.text ?? '').trim();
  return [...items].sort((a, b) => Number(blank(a)) - Number(blank(b)) || (blank(a) ? 0 : byText(a, b)));
}

/** Items in position order. */
export function byPosition(items) {
  return [...items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/** Items after a reorder: the same positions the server gives (1, 2, 3...); ones not listed keep theirs. */
export function withOrder(items, uuids) {
  const at = new Map(uuids.map((u, i) => [u, i + 1]));
  return byPosition(items.map(i => (at.has(i.uuid) ? { ...i, position: at.get(i.uuid) } : i)));
}
