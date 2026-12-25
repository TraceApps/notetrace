/**
 * A paste that lands on the page itself belongs to the notes page or the open
 * note (#49), unless something else is in front to take it: a dialog or menu,
 * or Trace's panel, which is open without holding focus.
 */
const IN_FRONT = '[aria-modal="true"], .dialog-backdrop, .pop-backdrop, .as-backdrop, body > .panel';
const TAKES_PASTE = 'input, textarea, select, [contenteditable="true"], .editor-panel';

/** @param own the open note's own panel, which doesn't count as in front of it */
export function pasteIsForPage(e, own = null) {
  if (e.defaultPrevented || e.target?.closest?.(TAKES_PASTE)) return false;
  return ![...document.querySelectorAll(IN_FRONT)].some(el => el !== own);
}
