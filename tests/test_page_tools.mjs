import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { nextZoom, STEPS } = require('../src/renderer/page-tools.js');
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('zoom goes a step at a time, stops at both ends, and comes back to actual size', () => {
  assert.equal(nextZoom(1, 1), 1.1);
  assert.equal(nextZoom(1, -1), 0.9);
  assert.equal(nextZoom(1.1000000238, 1), 1.25); // what Chromium hands back
  assert.equal(nextZoom(1.1000000238, -1), 1);
  assert.equal(nextZoom(STEPS.at(-1), 1), STEPS.at(-1));
  assert.equal(nextZoom(STEPS[0], -1), STEPS[0]);
  assert.equal(nextZoom(2.5, 0), 1);
});

test('a shortcut the toolbar handles is in the menu too, so it works while a page has the keyboard', () => {
  const main = read('src/main/index.js');
  for (const keys of ['F', 'P', 'L', 'D', 'B', 'Shift+B', 'Shift+L', '-', '0', 'Plus']) {
    assert.ok(main.includes(`'CmdOrCtrl+${keys}'`), `CmdOrCtrl+${keys}`);
  }
});

test('every menu message the browser listens for is one the preload lets through', () => {
  const preload = read('src/preload/ui.js');
  const listened = [...read('src/renderer/renderer.js').matchAll(/ipcRenderer\.on\('((?:menu-|page-zoom)[^']*)'/g)].map(m => m[1]);
  assert.ok(listened.includes('menu-find'));
  for (const channel of listened) assert.ok(preload.includes(`'${channel}'`), channel);
});
