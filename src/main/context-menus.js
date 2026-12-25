'use strict';

/**
 * The right-click menus of the browser window: tabs, bookmarks, bookmark folders
 * and the bookmarks bar. They are native menus. A window asks for one, saying what was clicked, and
 * gets back what was chosen. It keeps hold of the clicked item itself, so a menu
 * can only ever act on that item in that window.
 * Has no Electron import: Menu is passed in.
 */

const SEPARATOR = { type: 'separator' };
const MOST_FOLDERS = 200;
const MOST_TABS = 500;

// In a menu label "&" marks a shortcut letter, so a real one is doubled
const plain = (text) => String(text).replace(/&/g, '&&');

const MENUS = {
  tab: (state, item) => [
    item('new', 'New tab'),
    item('duplicate', 'Duplicate'),
    item('pin', state.pinned ? 'Unpin' : 'Pin'),
    item('mute', state.muted ? 'Unmute' : 'Mute'),
    item('move-window', 'Move to new window', { enabled: state.canMove === true }),
    SEPARATOR,
    item('close', 'Close'),
    item('close-others', 'Close other tabs', { enabled: state.canCloseOthers === true }),
    item('close-right', 'Close tabs to the right', { enabled: state.canCloseRight === true }),
    SEPARATOR,
    item('reopen', 'Reopen closed tab', { enabled: state.canReopen === true })
  ],
  // Every tab in the window, for when they do not all fit in the strip. The one on screen is ticked.
  'all-tabs': (state, item) => (Array.isArray(state.tabs) ? state.tabs : [])
    .filter(tab => tab && Number.isInteger(tab.id))
    .slice(0, MOST_TABS)
    .map(tab => item('show', plain(String(tab.title || 'Tab').slice(0, 80)), { type: 'checkbox', checked: tab.active === true }, tab.id)),
  bookmark: (state, item) => {
    const folders = (Array.isArray(state.folders) ? state.folders : [])
      .filter(name => typeof name === 'string' && name)
      .slice(0, MOST_FOLDERS);
    return [
      item('open', 'Open'),
      item('open-new', 'Open in new tab'),
      SEPARATOR,
      item('edit', 'Edit…'),
      {
        label: 'Move to folder',
        // The folder it is in is ticked and cannot be chosen
        submenu: folders.map(name => item('move', plain(name), {
          type: 'checkbox', checked: name === state.folder, enabled: name !== state.folder
        }, name))
      },
      item('delete', 'Delete')
    ];
  },
  // The default folder stays as it is, so both are greyed out for it
  folder: (state, item) => [
    item('rename', 'Rename…', { enabled: state.canChange === true }),
    item('delete', 'Delete…', { enabled: state.canChange === true })
  ],
  'bookmarks-bar': (state, item) => [
    item('bookmark-page', 'Bookmark this page', { enabled: state.canBookmark === true }),
    item('new-folder', 'New folder…'),
    SEPARATOR,
    item('hide-bar', 'Hide the bar')
  ]
};

/** The template for one menu, or null for a menu that does not exist. */
function menuTemplate(kind, state, choose) {
  if (!Object.hasOwn(MENUS, kind)) return null;
  const item = (action, label, extra = {}, value = null) =>
    ({ ...extra, id: action, label, click: () => choose({ action, value }) });
  return MENUS[kind](state || {}, item);
}

// The choice can be reported just after the menu says it has closed
const CHOICE_GRACE_MS = 150;

/** Where to open a menu asked for from the keyboard, in the window's own units. */
function position(at, zoom) {
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return {};
  return {
    x: Math.max(0, Math.round(at.x * zoom)),
    y: Math.max(0, Math.round(at.y * zoom)),
    sourceType: 'keyboard'
  };
}

/** Shows a menu over `window`. Resolves with { action, value }, or null when dismissed. */
function showContextMenu({ Menu, window, kind, state, at = null, zoom = 1 }) {
  return new Promise((resolve) => {
    const template = menuTemplate(kind, state, resolve);
    if (!template) {
      resolve(null);
      return;
    }
    Menu.buildFromTemplate(template).popup({
      window,
      ...position(at, zoom), // without it, the menu opens at the mouse pointer
      callback: () => setTimeout(() => resolve(null), CHOICE_GRACE_MS)
    });
  });
}

/** The menu of a text box. A password can be pasted in, but not cut or copied out. */
function textTemplate({ editFlags = {}, formControlType } = {}) {
  const secret = formControlType === 'input-password';
  const item = (role, can) => ({ role, enabled: Boolean(can) });
  return [
    item('undo', editFlags.canUndo),
    item('redo', editFlags.canRedo),
    SEPARATOR,
    item('cut', editFlags.canCut && !secret),
    item('copy', editFlags.canCopy && !secret),
    item('paste', editFlags.canPaste),
    item('selectAll', editFlags.canSelectAll)
  ];
}

/**
 * Right-click, the Menu key and Shift+F10 in the text boxes of a window: the address
 * bar, Find, Spotlight, Settings. Electron shows no menu of its own (#127). Web pages in
 * tabs have their own, and a window's menus on tabs and bookmarks cancel the event first.
 */
function offerTextMenu({ Menu, contents, windowOf }) {
  contents.on('context-menu', (_event, params) => {
    if (!params.isEditable) return;
    const window = windowOf(contents);
    Menu.buildFromTemplate(textTemplate(params)).popup({
      ...(window ? { window } : {}),
      ...(params.frame ? { frame: params.frame } : {}),
      // Without a place it opens at the mouse pointer, which a key press leaves elsewhere
      ...(params.menuSourceType === 'keyboard' ? { x: params.x, y: params.y, sourceType: 'keyboard' } : {})
    });
  });
}

module.exports = { menuTemplate, showContextMenu, textTemplate, offerTextMenu };
