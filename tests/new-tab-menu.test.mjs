// The menu beside the "+" button: its words and wiring. The mouse and keyboard behaviour is driven in the packaged-app check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { shortcut, offered } = require('../src/renderer/new-tab-menu.js');
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('shortcuts are written the way this computer writes them', () => {
  assert.equal(shortcut('T', false), 'Ctrl+T');
  assert.equal(shortcut('Shift+N', false), 'Ctrl+Shift+N');
  assert.equal(shortcut('T', true), 'Cmd+T');
});

test('the containers offered leave out the default and the ephemeral one, and survive a bad list', () => {
  const list = [{ id: 'default', name: 'Default' }, { id: 'work', name: 'Work' }, { id: 'ephemeral', name: 'x' }, null, { name: 'no id' }];
  assert.deepEqual(offered(list).map(c => c.id), ['work']);
  assert.deepEqual(offered(undefined), []);
});

test('the page has the arrow and an accessible menu, loads the script before renderer.js, and keeps “+” a normal tab', () => {
  const html = read('src/renderer/index.html');
  assert.match(html, /<button id="btn-new-tab-menu" class="new-tab-arrow" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="new-tab-menu"/);
  assert.match(html, /<div id="new-tab-menu"[^>]*role="menu"/);
  assert.ok(html.indexOf('new-tab-menu.js') > 0 && html.indexOf('new-tab-menu.js') < html.indexOf('src="renderer.js"'));
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /btnNewTab\.addEventListener\('click', \(\) => createTab\(\)\);/);
  assert.match(renderer, /newEphemeral: \(\) => createTab\(null, true, 'ephemeral', true\)/);
  assert.match(renderer, /manage: \(\) => openSettingsModal\('containers'\)/);
  assert.match(renderer, /name: 'newtab'/, 'it is one of the toolbar menus, so only one is open at a time');
});

test('the menu can be reached without a mouse and read by a screen reader', () => {
  const code = read('src/renderer/new-tab-menu.js');
  for (const part of ["role: 'menuitem'", "'aria-haspopup'", "'aria-expanded'", "'aria-keyshortcuts'", "e.key === 'ArrowDown'", "e.key === 'Escape'", "'contextmenu'", "'pointerdown'"]) {
    assert.ok(code.includes(part), part);
  }
});
