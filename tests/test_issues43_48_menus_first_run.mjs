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
const { createMenus } = require('../src/renderer/menus.js');
const renderer = read('src/renderer/renderer.js');
const html = read('src/renderer/index.html');
const css = read('src/renderer/style.css');

function toolbar() {
  const make = (name) => {
    const panel = { contains: (t) => t === `${name}-panel` || t === `${name}-item` };
    const button = { contains: (t) => t === `${name}-button` };
    const menu = { name, open: false, parts: () => [panel, button, null], isOpen: () => menu.open, close: () => { menu.open = false; } };
    return menu;
  };
  const list = ['shields', 'apps', 'bookmarks'].map(make);
  const open = () => list.filter(m => m.open).map(m => m.name);
  return { menus: createMenus(list), list, open };
}

describe('#43: toolbar drop-downs', () => {
  it('keeps only one open when another’s button is pressed', () => {
    const { menus, list, open } = toolbar();
    list[0].open = true;
    menus.clicked('apps-button');
    list[1].open = true; // the button's own handler
    assert.deepEqual(open(), ['apps']);
  });

  it('closes on a click elsewhere, and not on a click inside', () => {
    const { menus, list, open } = toolbar();
    list[2].open = true;
    menus.clicked('bookmarks-item');
    assert.deepEqual(open(), ['bookmarks']);
    menus.clicked('address-bar');
    assert.deepEqual(open(), []);
  });

  it('says whether anything was closed', () => {
    const { menus, list } = toolbar();
    assert.equal(menus.closeAll(), false);
    list[1].open = true;
    assert.equal(menus.closeAll(), true);
  });

  it('covers all six, and closes them when a page is used, the tab changes or Esc is pressed', () => {
    const block = renderer.slice(renderer.indexOf('const toolbarMenus = createMenus(['), renderer.indexOf("// Seen on the way down"));
    for (const id of ['ecosystem-dropdown', 'bookmarks-dropdown', 'vault-dropdown', 'container-picker-menu', 'workspace-dropdown-menu']) {
      assert.ok(block.includes(`'${id}'`), id);
      assert.ok(html.includes(`id="${id}"`), id);
    }
    assert.match(block, /name: 'shields'/);
    for (const id of ['btn-ecosystem', 'btn-bookmarks-toggle', 'btn-vault-toggle', 'omnibar-container-badge', 'workspace-pill']) {
      assert.ok(html.includes(`id="${id}"`), id);
    }
    // Except in a small question asked from a menu, which leaves that menu open (#69)
    assert.match(renderer, /addEventListener\('click', \(e\) => \{\s*if \(!inQuestion\(e\.target\)\) toolbarMenus\.clicked\(e\.target\);\s*\}, true\)/);
    assert.match(renderer, /const inQuestion = \(target\) => Boolean\(target\.closest\?\.\('dialog\.input-dialog'\)\);/);
    assert.match(renderer, /webviewEl\.addEventListener\('focus', \(\) => toolbarMenus\.closeAll\(\)\)/);
    assert.match(renderer, /function switchTab\(id\) \{\s*if \(!tabs\.has\(id\)\) return;\s*toolbarMenus\.closeAll\(\);/);
    assert.match(renderer, /if \(e\.key === 'Escape' && !inQuestion\(e\.target\)\) toolbarMenus\.closeAll\(\);\s*\}, true\)/);
    assert.ok(html.indexOf('src="menus.js"') < html.indexOf('src="renderer.js"'));
  });
});

/** The real loadBookmarks(), over a stand-in for localStorage that records writes. */
function bookmarksFrom(stored) {
  const writes = [];
  const store = new Map(stored === undefined ? [] : [['recon_bookmarks', stored]]);
  const source = renderer.slice(renderer.indexOf('function loadBookmarks() {'), renderer.indexOf('function saveBookmarks(bms) {'));
  const context = vm.createContext({
    console: { error() {} },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (...a) => writes.push(a) }
  });
  vm.runInContext(source, context);
  return { list: JSON.parse(vm.runInContext('JSON.stringify(loadBookmarks())', context)), writes };
}

describe('#45: no starter bookmarks, and existing ones untouched', () => {
  it('gives a new install none, without writing anything', () => {
    assert.deepEqual(bookmarksFrom(undefined), { list: [], writes: [] });
    assert.doesNotMatch(renderer, /DEFAULT_BOOKMARKS|id: 'bm_[1-5]'/);
  });

  it('returns an existing user’s list exactly as saved, the old starter five included', () => {
    const saved = [
      { id: 'bm_1', title: 'Recon Towers Hub', url: 'https://recontowers.com', folder: 'Favorites', favicon: '⚡', createdAt: 1000 },
      { id: 'bm_5', title: 'DuckDuckGo', url: 'https://duckduckgo.com', folder: 'Search', favicon: '🦆', createdAt: 5000 },
      { id: 'mine', title: 'Mine', url: 'https://mine.example', folder: 'Own', extra: true }
    ];
    assert.deepEqual(bookmarksFrom(JSON.stringify(saved)), { list: saved, writes: [] });
  });

  it('keeps an emptied list empty, and never writes over one it cannot read', () => {
    assert.deepEqual(bookmarksFrom('[]'), { list: [], writes: [] });
    for (const unreadable of ['{ half', '{"not":"a list"}']) {
      assert.deepEqual(bookmarksFrom(unreadable), { list: [], writes: [] }, unreadable);
    }
  });
});

describe('#44: the bookmarks bar is off until turned on', () => {
  it('is hidden in the markup, with both switches unticked', () => {
    assert.match(html, /<div id="bookmarks-bar"[^>]*style="display: none;/);
    for (const id of ['toggle-bookmarks-bar', 'settings-toggle-bookmarks-bar']) {
      assert.doesNotMatch(html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))[0], /checked/, id);
    }
  });

  it('shows only for a saved "true"', () => {
    const reads = [...renderer.matchAll(/localStorage\.getItem\('recon_show_bookmarks_bar'\)([^;)\n]*)/g)].map(m => m[1].trim());
    assert.ok(reads.length >= 3);
    for (const comparison of reads) assert.equal(comparison, "=== 'true'");
  });
});

describe('#46, #47, #48: layout and badge', () => {
  const rule = (selector) => {
    const start = css.indexOf(`\n${selector} {\n`);
    assert.ok(start > -1, selector);
    return css.slice(start, css.indexOf('\n}', start));
  };

  it('keeps the Send Research Clip row on one line', () => {
    assert.match(rule('.menu-item-clip'), /white-space: nowrap/);
  });

  it('lets Settings grow with the window and keeps the list entries whole', () => {
    // Its size is the shared one (recon-theme 0.13.0), so style.css gives it none of its own
    assert.match(read('src/renderer/index.html'), /<dialog id="settings-modal" class="[^"]*\brt-window\b[^"]*">/);
    assert.doesNotMatch(rule('.settings-modal'), /(width|height):/);
    assert.match(read('src/renderer/shared/theme/shell.css'), /dialog:is\(\.rt-window, \.rt-prefs\) \{[^}]*width: var\(--rt-window-width\)/);
    assert.match(rule('.settings-nav-btn'), /flex-shrink: 0;[\s\S]*white-space: nowrap;/);
    assert.match(renderer, /addEventListener\('resize', \(\) => \{\s*for \(const property of \['position', 'margin', 'left', 'top'\]\)/);
  });

  it('asks the Builds badge about tag pushes, not the main branch', () => {
    const badge = read('README.md').split('\n').find(l => l.startsWith('[![Build Status]'));
    assert.match(badge, /release\.yml\?event=push&/);
    assert.doesNotMatch(badge, /branch=main/);
  });
});
