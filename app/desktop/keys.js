// Shortcuts caught while a web page has the keyboard. The interface handles its own when it has focus.

// Same keys as ui-desktop/main.js. Left to the page on purpose: Ctrl+B (bold) and Ctrl+[ ] (indent).
const PLAIN = {
  t: 'new-tab', w: 'close-tab', F4: 'close-tab', l: 'focus-address', r: 'reload', k: 'command-bar', '\\': 'split', f: 'find',
  d: 'bookmark', h: 'library', ',': 'settings', p: 'print', s: 'save-page', '=': 'zoom-in', '+': 'zoom-in', '-': 'zoom-out', 0: 'zoom-reset',
};
const WITH_SHIFT = { t: 'reopen-tab', n: 'private-tab', r: 'reader', z: 'zap', e: 'trace', s: 'split', b: 'breakers', c: 'copy', l: 'fill-login', '+': 'zoom-in', _: 'zoom-out' };

export function commandFor(input) {
  if (input.type !== 'keyDown' || input.isComposing) return null;
  const { control, shift, alt, meta } = input;
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
  if (meta) return null;
  if (alt && !control && !shift) {
    if (key === 'ArrowLeft') return 'back';
    if (key === 'ArrowRight') return 'forward';
    if (key === 'd') return 'focus-address';
    return null;
  }
  if (!control && !alt && !shift) {
    if (key === 'F5') return 'reload';
    if (key === 'F6') return 'focus-address';
    return null;
  }
  // Ctrl+Alt is AltGr on many layouts: leave it to the page.
  if (!control || alt) return null;
  if (key === 'Tab') return shift ? 'prev-tab' : 'next-tab';
  if (key === 'PageDown') return 'next-tab';
  if (key === 'PageUp') return 'prev-tab';
  const table = shift ? WITH_SHIFT : PLAIN;
  return Object.hasOwn(table, key) ? table[key] : null;
}

// Commands after which the user types into the interface, so it needs the keyboard.
export const NEEDS_UI = new Set(['new-tab', 'focus-address', 'command-bar', 'trace', 'find', 'private-tab', 'breakers', 'library', 'settings']);
