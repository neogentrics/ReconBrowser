import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { toAdd, SITES, FOLDER } = require('../src/renderer/publishing-bookmarks.js');

test('a new profile gets every publishing site, in one folder', () => {
  const added = toAdd([]);
  assert.equal(added.length, SITES.length);
  assert.ok(added.every(b => b.folder === FOLDER && b.url.startsWith('https://')));
  assert.equal(new Set(added.map(b => b.id)).size, added.length);
});

test('a site already bookmarked is not added a second time', () => {
  const titles = toAdd([{ url: 'https://kdp.amazon.com/en_US/bookshelf' }, { url: 'https://lulu.com/' }, { url: 'not an address' }])
    .map(b => b.title);
  assert.ok(!titles.includes('Amazon KDP') && !titles.includes('Lulu'));
  // Another part of the same host is not the publishing page
  assert.ok(toAdd([{ url: 'https://play.google.com/store/apps' }]).some(b => b.title.startsWith('Google Play Books')));
});

test('the window adds them once, before it first draws the bookmarks', () => {
  const page = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
  assert.ok(page.indexOf('publishing-bookmarks.js') < page.indexOf('"renderer.js"'));
  const window_ = fs.readFileSync(new URL('../src/renderer/renderer.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(window_, /if \(localStorage\.getItem\('recon_publishing_bookmarks'\)\) return;/);
  assert.match(window_, /addPublishingBookmarks\(\);\nrenderBookmarks\(\);/);
});
