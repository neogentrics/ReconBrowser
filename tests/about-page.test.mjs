// The About page says only what is true, shows the answer to Check for Updates, and lists the licences.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { LICENCES, lockTag, bundledNoticeFiles } = require('../src/main/licences.js');

test('the description keeps only what is true', () => {
  const html = read('src/renderer/index.html');
  const descriptions = [...html.matchAll(/class="about-desc"[^>]*>([\s\S]*?)<\/p>/g)].map(m => m[1]);
  assert.equal(descriptions.length, 2);
  for (const text of descriptions) assert.doesNotMatch(text, /zero telemetry|bloat-free|privacy-hardened/i);
  assert.equal((html.match(/the browser keeps no analytics about you/g) || []).length, 2, 'the Settings page and the About window say the same');
});

test('the theme and shared-code versions come from the lock files, and the lock files ship in the app', () => {
  assert.match(lockTag(root, 'theme.lock'), /^v\d+\.\d+\.\d+$/);
  assert.match(lockTag(root, 'core.lock'), /^v\d+\.\d+\.\d+$/);
  assert.equal(lockTag(root, 'missing.lock'), '');
  const files = JSON.parse(read('package.json')).build.files;
  assert.ok(files.includes('theme.lock') && files.includes('core.lock'));
});

test('every library the app bundles has a licence on the list', () => {
  const pkg = JSON.parse(read('package.json'));
  const listed = LICENCES.map(l => l.name.toLowerCase()).join('|');
  for (const bundled of ['electron', 'electron-updater', 'onnxruntime-web']) {
    assert.ok(bundled in { ...pkg.dependencies, ...pkg.devDependencies }, `${bundled} is in package.json`);
    assert.ok(listed.includes(bundled.replace('onnxruntime-web', 'onnx runtime web')), `${bundled} has a licence line`);
  }
  for (const item of LICENCES) {
    assert.ok(item.name && item.licence && /^https:\/\//.test(item.url), JSON.stringify(item));
  }
});

test('the notices that come with the program are found beside it, and only if they exist', () => {
  const present = new Set(['/app/LICENSE.electron.txt']);
  assert.deepEqual(bundledNoticeFiles({ execPath: '/app/recon-browser', exists: (f) => present.has(f) }), ['/app/LICENSE.electron.txt'].map(f => path.join('/app', 'LICENSE.electron.txt')));
  assert.deepEqual(bundledNoticeFiles({ execPath: '/app/recon-browser', exists: () => false }), []);
});

test('Check for Updates answers on the page: up to date, available, ready, and a plain error, each with when', () => {
  const renderer = read('src/renderer/renderer.js');
  const main = read('src/main/index.js');
  assert.match(main, /ipcMain\.handle\('update:check'/);
  for (const words of ['You are up to date', 'is available', 'is ready to install', 'The check did not work', 'Last checked at', 'Open the download page', 'Release notes']) {
    assert.ok(renderer.includes(words), words);
  }
  assert.match(renderer, /Copy Version Details|settingsAboutCopy/);
  const copy = renderer.slice(renderer.indexOf('settingsAboutCopy.addEventListener'));
  for (const field of ['info.version', 'info.electron', 'info.osName', 'info.theme']) assert.ok(copy.includes(field), field);
});
