// Right-click menu for web pages.
import { Menu, clipboard } from 'electron';

const short = (text, max = 28) => { const t = text.replace(/\s+/g, ' ').trim(); return (t.length > max ? t.slice(0, max) + '…' : t).replace(/&/g, '&&'); };
const copy = (text) => { clipboard.writeText(text).catch(() => {}); };
// A decoded %0A would otherwise paste as a line break, which a terminal runs.
const mailAddress = (url) => { const raw = url.slice(7).split('?')[0]; try { return decodeURIComponent(raw).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ''); } catch { return raw; } };
const isWeb = (url) => /^https?:\/\//i.test(url);

export function showPageMenu({ window, contents, params, emit, searchUrl, open }) {
  const groups = [];
  const { linkURL, srcURL, mediaType, isEditable, editFlags, misspelledWord, dictionarySuggestions } = params;
  const selection = params.selectionText.trim();
  const history = contents.navigationHistory;

  if (isEditable && misspelledWord) {
    groups.push([
      ...dictionarySuggestions.slice(0, 4).map((word) => ({ label: word.replace(/&/g, '&&'), click: () => contents.replaceMisspelling(word) })),
      { label: 'Add to dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(misspelledWord) },
    ]);
  }
  if (isWeb(linkURL)) {
    groups.push([
      { label: 'Open link in new tab', click: () => open(linkURL, true) },
      { label: 'Copy link', click: () => copy(linkURL) },
      { label: 'Save link', click: () => contents.downloadURL(linkURL) },
    ]);
  } else if (/^mailto:/i.test(linkURL)) {
    groups.push([{ label: 'Copy email address', click: () => copy(mailAddress(linkURL)) }]);
  }
  if (mediaType === 'image') {
    const items = [];
    if (isWeb(srcURL)) items.push({ label: 'Open image in new tab', click: () => open(srcURL, true) });
    if (params.hasImageContents) items.push({ label: 'Copy image', click: () => contents.copyImageAt(params.x, params.y) });
    if (isWeb(srcURL)) items.push({ label: 'Save image', click: () => contents.downloadURL(srcURL) });
    groups.push(items);
  }
  if (isEditable) {
    if (['input-password', 'input-email', 'input-text'].includes(params.formControlType)) groups.push([{ label: 'Fill a saved login', click: () => emit('command', { name: 'fill-login' }) }]);
    groups.push([
      { label: 'Undo', enabled: editFlags.canUndo, click: () => contents.undo() },
      { label: 'Cut', enabled: editFlags.canCut, click: () => contents.cut() },
      { label: 'Copy', enabled: editFlags.canCopy, click: () => contents.copy() },
      { label: 'Paste', enabled: editFlags.canPaste, click: () => contents.paste() },
      { label: 'Select all', enabled: editFlags.canSelectAll, click: () => contents.selectAll() },
    ]);
  } else if (selection) {
    groups.push([
      { label: 'Copy', click: () => contents.copy() },
      { label: `Search for "${short(selection)}"`, click: async () => open(await searchUrl(selection.slice(0, 500)), false) },
    ]);
  }
  if (!groups.some((g) => g.length)) {
    groups.push([
      { label: 'Back', enabled: history.canGoBack(), click: () => emit('command', { name: 'back' }) },
      { label: 'Forward', enabled: history.canGoForward(), click: () => emit('command', { name: 'forward' }) },
      { label: 'Reload', click: () => emit('command', { name: 'reload' }) },
    ], [
      { label: 'Reader', click: () => emit('command', { name: 'reader' }) },
      { label: 'Zap something', click: () => emit('command', { name: 'zap' }) },
      { label: 'Save page', click: () => emit('command', { name: 'save-page' }) },
      { label: 'Print', click: () => contents.print({}, () => {}) },
    ]);
  }
  groups.push([{ label: 'Inspect', click: () => contents.inspectElement(params.x, params.y) }]);

  const template = groups.filter((g) => g.length).flatMap((group, i) => (i ? [{ type: 'separator' }, ...group] : group));
  Menu.buildFromTemplate(template).popup({ window });
}
