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
const folders = require('../src/renderer/bookmark-folders.js');
const folderHistory = require('../src/renderer/folder-history.js');
const renderer = read('src/renderer/renderer.js');

const piece = (from, to) => renderer.slice(renderer.indexOf(from), renderer.indexOf(to));

/** The window's real bookmark and folder functions, over a stand-in for localStorage. */
function app(stored = {}) {
  const store = new Map(Object.entries(stored));
  const writes = [];
  const toasts = [];
  const context = vm.createContext({
    bookmarkFolders: folders,
    folderHistory,
    selectBookmarkFolder: { value: 'all' },
    renderBookmarks() {},
    showToast: (text) => toasts.push(text),
    console: { error() {} },
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => { writes.push(key); store.set(key, String(value)); }
    }
  });
  vm.runInContext(piece('function loadBookmarks() {', 'function renderBookmarks() {'), context);
  const run = (code) => {
    const result = vm.runInContext(`JSON.stringify(${code})`, context);
    return result === undefined ? undefined : JSON.parse(result);
  };
  return { run, writes, toasts, text: (key) => store.get(key) ?? null };
}

const page = { id: 'bm_1', title: 'A page', url: 'https://example.com/', folder: 'Favorites', favicon: '★', createdAt: 1 };
const existing = JSON.stringify([page]);

describe('#54: + Folder', () => {
  it('creates an empty folder and does not touch any bookmark', () => {
    const browser = app({ recon_bookmarks: existing });
    assert.equal(browser.run("createFolder('Reading')"), 'Reading');
    assert.equal(browser.text('recon_bookmarks'), existing, 'the saved bookmarks are byte for byte the same');
    // The folder, and a note that it was made (see #69)
    assert.deepEqual(browser.writes, ['recon_bookmark_folders', 'recon_bookmark_folder_changes']);
    assert.deepEqual(browser.run('allFolders()'), ['Favorites', 'Reading']);
  });

  it('works with no bookmarks and no tab, and the folder is still there next time', () => {
    const first = app();
    first.run("createFolder('Later')");
    const next = app({ recon_bookmark_folders: first.text('recon_bookmark_folders') });
    assert.deepEqual(next.run('allFolders()'), ['Later']);
  });

  it('refuses an empty name, a name already used and "all"', () => {
    const browser = app({ recon_bookmarks: existing });
    for (const name of ['', '   ', 'favorites', 'Favorites', 'All']) {
      assert.equal(browser.run(`createFolder(${JSON.stringify(name)})`), null, name);
    }
    assert.deepEqual(browser.writes, []);
    assert.match(browser.toasts.join('\n'), /already exists/);
  });

  it('no longer asks for the current tab or adds a bookmark', () => {
    const handler = piece('if (btnNewBookmarkFolder) {', 'if (settingsToggleBookmarksBar) {');
    assert.match(handler, /createFolder\(typed\)/);
    assert.doesNotMatch(handler, /addBookmark|activeTab|current page/i);
  });
});

describe('#54: folders stay', () => {
  it('keeps a folder when its last bookmark is deleted', () => {
    const browser = app({ recon_bookmarks: existing });
    browser.run("deleteBookmark('bm_1')");
    assert.deepEqual(browser.run('loadBookmarks()'), []);
    assert.deepEqual(browser.run('allFolders()'), ['Favorites']);
  });

  it('keeps both folders when a bookmark moves from one to another', () => {
    const browser = app({ recon_bookmarks: JSON.stringify([{ ...page, folder: 'Old' }]) });
    browser.run('saveBookmarks(loadBookmarks().map(b => ({ ...b, folder: "New" })))');
    assert.deepEqual(browser.run('allFolders()'), ['New', 'Old']);
  });

  it('lists an existing user’s folders without writing anything or changing bookmarks', () => {
    const old = JSON.stringify([page, { ...page, id: 'bm_2', url: 'https://b.example/', folder: 'Work' }, { ...page, id: 'bm_3', url: 'https://c.example/', folder: undefined }]);
    const browser = app({ recon_bookmarks: old });
    assert.deepEqual(browser.run('allFolders()'), ['Favorites', 'Work']);
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.text('recon_bookmarks'), old);
  });

  it('treats a damaged folder list as empty', () => {
    for (const bad of ['{', '"Work"', '[1,null,""]', '{"a":1}']) {
      assert.deepEqual(folders.readFolders(bad), [], bad);
    }
  });

  it('fills the folder list from the saved folders, and says when one is empty', () => {
    const render = piece('function renderBookmarks() {', 'function setBookmarksBarVisibility');
    assert.match(render, /folderHistory\.listFolders\(loadFolders\(\), bms, loadFolderOrder\(\)\)/);
    assert.match(render, /This folder is empty\./);
    assert.match(renderer, /recon_bookmark_folders: \(\) => renderBookmarks\(\)/, 'other windows redraw too');
    const html = read('src/renderer/index.html');
    assert.ok(html.indexOf('src="bookmark-folders.js"') < html.indexOf('src="renderer.js"'));
  });
});

describe('#54: backup and sync keep empty folders', () => {
  const { SyncManager } = require('../src/main/sync.js');
  const sync = Object.create(SyncManager.prototype);

  it('joins the folders of both sides', () => {
    const merged = sync.mergeData({ bookmarks: [], bookmarkFolders: ['Mine'] }, { bookmarks: [], bookmarkFolders: ['Theirs', 'Mine'] });
    assert.deepEqual(merged.bookmarkFolders, ['Mine', 'Theirs']);
    assert.deepEqual(sync.mergeData({}, { bookmarks: [] }).bookmarkFolders, [], 'data from an earlier version has none');
  });

  it('sends folders only when bookmarks are ticked', () => {
    const data = { bookmarks: [], bookmarkFolders: ['Mine'] };
    assert.deepEqual(Object.keys(sync.only(data, { bookmarks: true })), ['bookmarks', 'bookmarkFolders']);
    assert.deepEqual(sync.only(data, { bookmarks: false }), {});
  });

  it('hands them to the window, which adds them to its own list', () => {
    assert.match(read('src/main/index.js'), /forWindow: \{ bookmarks: data\.bookmarks, bookmarkFolders: data\.bookmarkFolders/);
    assert.equal(renderer.split('bookmarkFolders: loadFolders(),').length - 1, 2, 'backup and sync both send them');
    assert.match(renderer, /folders: list\(data\.bookmarkFolders\),/);
  });
});
