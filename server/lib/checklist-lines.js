/**
 * checklist-lines.js: lines of text as checklist items, the one rule for
 * switching a text note to a checklist (server, Android and an unsaved
 * note) and for pasting a list into a checklist.
 *
 * Bullets and numbering go, and `- [x]` tasks and struck-through lines
 * count as checked. Pure, no imports: the browser bundles it too.
 */

/** Text as [{ text, checked }], one per line that says something. */
export function linesToItems(text) {
  return String(text ?? '').split(/\r\n|\r|\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const task = l.match(/^[-*+]\s+\[([ xX])\]\s+(.*)$/);
      if (task) return { text: task[2], checked: task[1].toLowerCase() === 'x' };
      const bare = l.replace(/^([-*+•◦▪‣]|\d+[.)])\s+/, '');
      const struck = bare.match(/^~~(.+)~~$/);
      return struck ? { text: struck[1], checked: true } : { text: bare, checked: false };
    });
}
