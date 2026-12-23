import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const { menuTemplate, showContextMenu } = require('../src/main/context-menus.js');
const tabOrder = require('../src/renderer/tab-order.js');
const bookmarkEdits = require('../src/renderer/bookmark-edits.js');
const bookmarkFolders = require('../src/renderer/bookmark-folders.js');
const renderer = read('src/renderer/renderer.js');
const rightClick = read('src/renderer/right-click.js');
const html = read('src/renderer/index.html');
const main = read('src/main/index.js');
const plain = (value) => JSON.parse(JSON.stringify(value));
const labels = (items) => items.map(i => i.label || '—');

describe('#59: what the menus offer', () => {
  const all = { canCloseOthers: true, canCloseRight: true, canReopen: true };

  it('has the tab items in order, with Pin/Unpin and Mute/Unmute following the tab', () => {
    assert.deepEqual(labels(menuTemplate('tab', all)), ['New tab', 'Duplicate', 'Pin', 'Mute', '—',
      'Close', 'Close other tabs', 'Close tabs to the right', '—', 'Reopen closed tab']);
    const on = labels(menuTemplate('tab', { pinned: true, muted: true }));
    assert.ok(on.includes('Unpin') && on.includes('Unmute'));
  });

  it('greys out what has nothing to act on', () => {
    const off = Object.fromEntries(menuTemplate('tab', {}).filter(i => i.label).map(i => [i.label, i.enabled]));
    assert.deepEqual([off['Close other tabs'], off['Close tabs to the right'], off['Reopen closed tab']], [false, false, false]);
  });

  it('has the bookmark items, with every folder under Move to folder', () => {
    const menu = menuTemplate('bookmark', { folder: 'Work', folders: ['Favorites', 'R&D', 'Work', 7, ''] });
    assert.deepEqual(labels(menu), ['Open', 'Open in new tab', '—', 'Edit…', 'Move to folder', 'Delete']);
    const folders = menu.find(i => i.label === 'Move to folder').submenu;
    assert.deepEqual(folders.map(f => [f.label, f.checked, f.enabled]),
      [['Favorites', false, true], ['R&&D', false, true], ['Work', true, false]], '“&” is shown, not used as a shortcut mark');
  });

  it('has the bar items', () => {
    assert.deepEqual(labels(menuTemplate('bookmarks-bar', { canBookmark: true })), ['Bookmark this page', 'New folder…', '—', 'Hide the bar']);
  });

  it('reports the item chosen, and the real folder name', () => {
    const chosen = [];
    const menu = menuTemplate('bookmark', { folders: ['R&D'] }, (c) => chosen.push(c));
    menu.find(i => i.label === 'Delete').click();
    menu.find(i => i.label === 'Move to folder').submenu[0].click();
    assert.deepEqual(chosen, [{ action: 'delete', value: null }, { action: 'move', value: 'R&D' }]);
  });

  it('knows no other menu', () => {
    for (const kind of ['page', '__proto__', 'constructor', undefined]) assert.equal(menuTemplate(kind, {}), null, String(kind));
  });
});

describe('#59: showing a menu', () => {
  function fakeMenu() {
    const shown = [];
    return {
      shown,
      Menu: { buildFromTemplate: (template) => ({ popup: (options) => shown.push({ template, options }) }) }
    };
  }

  it('opens over the window that asked, at the mouse', async () => {
    const { Menu, shown } = fakeMenu();
    const window = { name: 'second' };
    const answer = showContextMenu({ Menu, window, kind: 'tab', state: {} });
    assert.equal(shown[0].options.window, window);
    assert.equal('x' in shown[0].options, false);
    shown[0].template.find(i => i.label === 'Duplicate').click();
    shown[0].options.callback();
    assert.deepEqual(await answer, { action: 'duplicate', value: null });
  });

  it('opens under the item for the keyboard, allowing for zoom', () => {
    const { Menu, shown } = fakeMenu();
    showContextMenu({ Menu, window: {}, kind: 'tab', state: {}, at: { x: 100, y: 40.4 }, zoom: 1.5 });
    const { x, y, sourceType } = shown[0].options;
    assert.deepEqual([x, y, sourceType], [150, 61, 'keyboard']);
  });

  it('still gets the choice when the menu reports closing first', async () => {
    const { Menu, shown } = fakeMenu();
    const answer = showContextMenu({ Menu, window: {}, kind: 'tab', state: {} });
    shown[0].options.callback();
    setTimeout(() => shown[0].template.find(i => i.label === 'Pin').click(), 10);
    assert.deepEqual(await answer, { action: 'pin', value: null });
  });

  it('answers null when dismissed', async () => {
    const { Menu, shown } = fakeMenu();
    const answer = showContextMenu({ Menu, window: {}, kind: 'tab', state: {} });
    shown[0].options.callback();
    assert.equal(await answer, null);
  });

  it('is only for the browser window’s own page, never a web page', () => {
    const start = main.indexOf("ipcMain.handle('menu:show'");
    const handler = main.slice(start, main.indexOf('\n});', start));
    assert.match(handler, /if \(!win \|\| win\.webContents !== event\.sender\) return null;/);
    assert.match(read('src/preload/ui.js'), /'menu:show'/);
  });
});

describe('#59: tab order, closing and reopening', () => {
  const isPinned = (t) => t.startsWith('P');

  it('keeps pinned tabs at the left without reordering either group', () => {
    assert.deepEqual(tabOrder.pinnedFirst(['a', 'P1', 'b', 'P2'], isPinned), ['P1', 'P2', 'a', 'b']);
  });

  it('closes the others, or those to the right, and keeps pinned tabs', () => {
    const shown = ['P1', 'a', 'b', 'c', 'd'];
    assert.deepEqual(tabOrder.tabsToClose('close-others', shown, 'b', isPinned), ['a', 'c', 'd']);
    assert.deepEqual(tabOrder.tabsToClose('close-right', shown, 'b', isPinned), ['c', 'd']);
    assert.deepEqual(tabOrder.tabsToClose('close-right', shown, 'P1', isPinned), ['a', 'b', 'c', 'd']);
    assert.deepEqual(tabOrder.tabsToClose('close-others', shown, 'gone', isPinned), []);
  });

  it('never remembers a private tab or an untouched start page', () => {
    assert.deepEqual(tabOrder.rememberClosed([], { url: 'https://a.example/', isEphemeral: true }), []);
    assert.deepEqual(tabOrder.rememberClosed([], { url: 'file:///app/startpage.html' }), []);
  });

  it('keeps the latest 25, and reopens the latest of the workspace showing', () => {
    let closed = [];
    for (let i = 0; i < 40; i++) closed = tabOrder.rememberClosed(closed, { url: `https://${i}.example/`, workspaceId: i % 2 ? 'a' : 'b' });
    assert.equal(closed.length, 25);
    assert.equal(tabOrder.lastClosedIn(closed, 'b').url, 'https://38.example/');
    assert.equal(tabOrder.lastClosedIn(closed, 'a').url, 'https://39.example/');
    assert.equal(tabOrder.lastClosedIn(closed, 'other'), null);
  });
});

describe('#59: changing one bookmark', () => {
  const list = [
    { id: 'bm_1', title: 'One', url: 'https://one.example/', folder: 'Favorites', createdAt: 1 },
    { id: 'bm_2', title: 'Two', url: 'https://two.example/Path?q=1', folder: 'Work', createdAt: 2 },
    { id: 'bm_3', title: 'Three', url: 'https://three.example', createdAt: 3 }
  ];
  const two = { id: 'bm_2', url: list[1].url };
  const others = (result) => result.filter(b => list.includes(b));

  it('renames it and leaves the address exactly as it was', () => {
    const { list: after } = bookmarkEdits.editBookmark(list, two, { title: 'Second', url: list[1].url });
    assert.deepEqual(after[1], { ...list[1], title: 'Second' });
    assert.deepEqual(others(after), [list[0], list[2]], 'the others are the same objects');
    const { list: kept } = bookmarkEdits.editBookmark(list, { id: 'bm_3', url: list[2].url }, { title: 'x', url: 'https://three.example' });
    assert.equal(kept[2].url, 'https://three.example', 'not rewritten with a trailing slash');
  });

  it('changes the address, adding https:// when it is left out', () => {
    const edit = (url) => bookmarkEdits.editBookmark(list, two, { title: 'Two', url });
    assert.equal(edit('new.example/page').list[1].url, 'https://new.example/page');
    assert.equal(edit('localhost:8080/x').list[1].url, 'https://localhost:8080/x');
    assert.equal(edit('gemini://capsule.example/').list[1].url, 'gemini://capsule.example/');
  });

  it('refuses an empty or unusable address, and one another bookmark has', () => {
    for (const url of ['', 'javascript:alert(1)', 'data:text/html,x', 'http://', 'https://one.example/']) {
      assert.ok(bookmarkEdits.editBookmark(list, two, { title: 'Two', url }).problem, url);
    }
  });

  it('keeps the old name when the new one is empty', () => {
    assert.equal(bookmarkEdits.editBookmark(list, two, { title: '  ', url: list[1].url }).list[1].title, 'Two');
  });

  it('moves and deletes only the clicked one, even after the list has changed', () => {
    const shuffled = [list[2], list[0], list[1]]; // another window sorted it differently
    assert.deepEqual(bookmarkEdits.moveBookmark(shuffled, two, 'Reading').list.map(b => [b.id, b.folder]),
      [['bm_3', undefined], ['bm_1', 'Favorites'], ['bm_2', 'Reading']]);
    assert.deepEqual(bookmarkEdits.removeBookmark(shuffled, two).list, [list[2], list[0]]);
    assert.match(bookmarkEdits.removeBookmark([list[0]], two).problem, /no longer there/);
    assert.equal(list.length, 3, 'the list given is not changed');
  });
});

/** The real right-click.js, over stand-ins for the window. `choice` is what the menu returns. */
function windowWith({ choice, bookmarks = [] }) {
  const done = [];
  const asked = [];
  const element = (id) => ({ style: {}, getAttribute: () => String(id), focus() {}, id });
  const tabs = new Map([1, 2, 3, 4].map(id => [id, { id, containerId: 'work', isEphemeral: false, tabEl: element(id) }]));
  let saved = bookmarks;
  const note = (name) => (...args) => { done.push([name, ...args]); return 99; };
  const context = vm.createContext({
    tabs, activeTabId: 1, currentActiveWorkspaceId: 'default', closedTabs: [], activeContainers: [{ id: 'default' }, { id: 'work' }],
    tabsContainer: { querySelectorAll: () => [...tabs.values()].map(t => t.tabEl) },
    bookmarksDropdown: { style: {} }, inputDlg: {}, tabOrder, bookmarkEdits, bookmarkFolders,
    createTab: note('createTab'), closeTab: note('closeTab'), switchTab: note('switchTab'), placeTabAfter: note('placeTabAfter'),
    setTabPinned: (tab, on) => done.push(['pin', tab.id, on]), setTabMuted: (tab, on) => done.push(['mute', tab.id, on]),
    keepPinnedTabsFirst() {}, currentTabAddress: (tab) => `https://tab-${tab.id}.example/`,
    openBookmark: note('open'), openBookmarkInNewTab: note('openNew'), showToast: note('toast'),
    loadBookmarks: () => saved, saveBookmarks: (list) => { saved = list; done.push(['saved']); },
    allFolders: () => ['Favorites', 'Work'], createFolder: note('createFolder'), addBookmark: note('addBookmark'),
    setBookmarksBarVisibility: note('barVisible'), askForText: async () => 'Typed',
    ipcRenderer: { invoke: async (channel, request) => { asked.push([channel, plain(request)]); return choice; } },
    document: { addEventListener() {} },
    // Claude link, off unless a test turns it on
    localControlUI: { CONTAINER: { id: 'claude' } },
    localControl: { reopenProblem: (id) => (id === 'claude' ? 'Claude link is off' : null) }
  });
  vm.runInContext(rightClick, context);
  return { context, tabs, done, asked, saved: () => saved };
}

describe('#59: a menu acts on what was clicked, not on what is showing', () => {
  const onTab = async (action, clicked = 3, extra) => {
    const w = windowWith({ choice: { action } });
    extra?.(w);
    await w.context.showTabMenu(w.tabs.get(clicked), null);
    return plain(w.done);
  };

  it('closes, pins and mutes the clicked tab while another is showing', async () => {
    assert.deepEqual(await onTab('close'), [['closeTab', 3]]);
    assert.deepEqual(await onTab('pin'), [['pin', 3, true]]);
    assert.deepEqual(await onTab('mute'), [['mute', 3, true]]);
  });

  it('duplicates the clicked tab in its container, next to it', async () => {
    assert.deepEqual(await onTab('duplicate'), [['createTab', 'https://tab-3.example/', true, 'work', false], ['placeTabAfter', 99, 3]]);
  });

  it('puts a new tab next to the clicked one', async () => {
    assert.deepEqual(await onTab('new'), [['createTab', null, true], ['placeTabAfter', 99, 3]]);
  });

  it('moves to the clicked tab before closing the one showing', async () => {
    assert.deepEqual(await onTab('close-others', 3), [['switchTab', 3], ['closeTab', 4], ['closeTab', 2], ['closeTab', 1]]);
    assert.deepEqual(await onTab('close-right', 2), [['closeTab', 4], ['closeTab', 3]]);
  });

  it('does nothing when the clicked tab has closed while the menu was open', async () => {
    assert.deepEqual(await onTab('duplicate', 3, (w) => {
      const tab = w.tabs.get(3);
      w.context.ipcRenderer.invoke = async () => { w.tabs.delete(3); return { action: 'duplicate' }; };
      w.tabs.set(3, tab);
    }), []);
  });

  it('does not reopen a tab whose container is gone, which would lose its proxy', async () => {
    const done = await onTab('reopen', 3, (w) => {
      w.context.closedTabs = [{ url: 'https://a.example/', containerId: 'deleted', workspaceId: 'default', position: 0 }];
    });
    assert.equal(done.filter(d => d[0] === 'createTab').length, 0);
    assert.match(done[0][1], /container has been deleted/);
  });

  it('reopens a closed Claude tab only while Claude link is on', async () => {
    const entry = { url: 'https://a.example/', containerId: 'claude', workspaceId: 'default', position: 0 };
    const off = await onTab('reopen', 3, (w) => { w.context.closedTabs = [entry]; });
    assert.deepEqual(off, [['toast', 'Claude link is off']]);
    const on = await onTab('reopen', 3, (w) => {
      w.context.closedTabs = [entry];
      w.context.localControl.reopenProblem = () => null;
      w.context.createTab = () => { w.done.push(['createTab', 'claude']); w.tabs.set(99, { id: 99, tabEl: {} }); return 99; };
      w.context.tabsContainer.querySelectorAll = () => [];
    });
    assert.deepEqual(on, [['createTab', 'claude']]);
  });

  const list = [
    { id: 'same', title: 'A', url: 'https://a.example/', folder: 'Favorites' },
    { id: 'same', title: 'B', url: 'https://b.example/', folder: 'Favorites' }
  ];
  const onBookmark = async (choice) => {
    const w = windowWith({ choice, bookmarks: list });
    await w.context.showBookmarkMenu(list[1], null);
    return w;
  };

  it('opens, deletes and moves the clicked bookmark', async () => {
    assert.deepEqual(plain((await onBookmark({ action: 'open' })).done), [['open', 'https://b.example/']]);
    assert.deepEqual(plain((await onBookmark({ action: 'open-new' })).done), [['openNew', 'https://b.example/']]);
    assert.deepEqual((await onBookmark({ action: 'delete' })).saved(), [list[0]]);
    assert.deepEqual((await onBookmark({ action: 'move', value: 'Work' })).saved().map(b => b.folder), ['Favorites', 'Work']);
  });

  it('moves only to a folder that exists', async () => {
    assert.deepEqual(plain((await onBookmark({ action: 'move', value: 'Nowhere' })).done), []);
  });

  it('does nothing when the menu is dismissed', async () => {
    assert.deepEqual((await onBookmark(null)).done, []);
  });

  it('runs the bar menu’s three items', async () => {
    const bar = async (action) => {
      const w = windowWith({ choice: { action } });
      await w.context.showBookmarksBarMenu(null);
      return plain(w.done);
    };
    assert.equal((await bar('bookmark-page'))[0][0], 'addBookmark');
    assert.deepEqual(await bar('new-folder'), [['createFolder', 'Typed']]);
    assert.deepEqual(await bar('hide-bar'), [['barVisible', false]]);
  });
});

describe('#59: closing a tab remembers it', () => {
  const source = renderer.slice(renderer.indexOf('/** `remember: false` is for a tab'), renderer.indexOf('function onTabNavigated('));

  function close(tab, options) {
    const el = { remove() {} };
    const tabs = new Map([[1, { id: 1, tabEl: el, ...tab }], [2, { id: 2, tabEl: { remove() {} } }]]);
    const context = vm.createContext({
      tabs, activeTabId: 2, closedTabs: [], tabOrder, tabsContainer: { querySelectorAll: () => [el] },
      ipcRenderer: { invoke: async () => {} }, currentTabAddress: (t) => t.url, updateSuspenderStats() {}, createTab() {}, switchTab() {},
      localControl: { tabClosed() {} }, // Claude link (PR #53) is told when a tab closes
      hasUnsentText: () => false, // nothing typed into these pages
      pageIdOf: () => undefined
    });
    vm.runInContext(source, context);
    context.closeTab(1, options);
    return plain(context.closedTabs);
  }

  it('remembers where it was, whether pinned, and its container', () => {
    assert.deepEqual(close({ url: 'https://a.example/', containerId: 'work', pinned: true }),
      [{ url: 'https://a.example/', containerId: 'work', pinned: true, muted: false, workspaceId: 'default', position: 0 }]);
  });

  it('forgets a private tab, and one the browser replaced itself', () => {
    assert.deepEqual(close({ url: 'https://a.example/', isEphemeral: true, partitionKey: 'recon_ephemeral_x' }), []);
    assert.deepEqual(close({ url: 'https://a.example/' }, { remember: false }), []);
    assert.match(renderer, /closeTab\(oldTabId, \{ remember: false \}\);/);
  });
});

describe('#59: the keyboard', () => {
  it('can reach tabs, bookmarks and the bar, and use arrow keys between them', () => {
    assert.match(html, /id="bookmarks-bar" class="bookmarks-bar toolbar" tabindex="0"/);
    assert.match(renderer, /tab\.tabEl\.tabIndex = tabId === id \? 0 : -1;/);
    assert.match(renderer, /setTabStop\(\[\.\.\.bookmarksBar\.querySelectorAll\('\.bookmark-bar-item'\)\]\);/);
    for (const wired of ["tabsContainer, '.tab', ['ArrowLeft', 'ArrowRight']", "bookmarksList, '.bookmark-dropdown-item', ['ArrowUp', 'ArrowDown']"]) {
      assert.ok(rightClick.includes(`wireArrowKeys(${wired});`), wired);
    }
    assert.match(rightClick, /event\.key === 'ContextMenu' \|\| \(event\.shiftKey && event\.key === 'F10'\)/);
  });

  it('moves with the arrows, wraps round, and presses with Enter', () => {
    const w = windowWith({ choice: null });
    let handler;
    const items = [0, 1, 2].map(i => ({ i, style: {}, matches: () => true, focus() { this.focused = true; }, click() { this.clicked = true; } }));
    w.context.wireArrowKeys({ addEventListener: (_n, fn) => { handler = fn; }, querySelectorAll: () => items }, '.x', ['ArrowLeft', 'ArrowRight']);
    const press = (target, key) => handler({ target, key, preventDefault() {} });
    press(items[0], 'ArrowLeft');
    assert.ok(items[2].focused);
    assert.deepEqual(items.map(i => i.tabIndex), [-1, -1, 0]);
    press(items[2], 'End'); press(items[1], 'Enter');
    assert.ok(items[1].clicked);
  });

  it('loads what the window needs before renderer.js, and wires it before the first tab', () => {
    for (const script of ['bookmark-edits.js', 'tab-order.js', 'right-click.js']) {
      assert.ok(html.indexOf(`src="${script}"`) < html.indexOf('src="renderer.js"'), script);
    }
    assert.match(renderer, /wireRightClickMenus\(\);\nif \(!reopenKeptTabs\(\)\) createTab\(getStartPageURL\(\)\);/);
    assert.match(html, /id="bookmark-dlg"/);
  });
});

describe('tabs: reorder by drag', () => {
  it('accepts a drag on every element it enters, or a drop on a tab’s title is lost', () => {
    assert.match(renderer, /addEventListener\('dragenter', \(e\) => \{\n    if \(draggedTabEl\) e\.preventDefault\(\);/);
  });
});
