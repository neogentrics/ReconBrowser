// What's new after an update: the shared reader and window (recon-core), and what is this browser's: where the last
// seen version is kept, how a first run is told from an update, and that the pieces are wired in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const { createWhatsNew, SETTING } = require('../src/main/whats-new.js');
const { entryFor } = require('../src/main/core/whats-new-notes/notes.js');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { version } = JSON.parse(read('package.json'));

const profile = (files = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whats-new-'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
};
const open = (userData, current = version) => createWhatsNew({ userData, appRoot: root, version: current });
const kept = (userData) => JSON.parse(fs.readFileSync(path.join(userData, SETTING), 'utf8')).seenVersion;

test('a first run shows nothing, and the version is kept', () => {
  const dir = profile();
  assert.equal(open(dir).ask({ onStart: true }).notes, null);
  assert.equal(kept(dir), version);
  assert.equal(open(dir).ask({ onStart: true }).notes, null, 'nor the next time');
});

test('a copy from before the window shows this version’s notes, once', () => {
  const dir = profile({ 'recon_containers.json': '[]' });
  const one = open(dir);
  const first = one.ask({ onStart: true });
  assert.deepEqual(first.notes.versions, [version]);
  assert.equal(first.version, version);
  assert.equal(one.ask({ onStart: true }).notes, null, 'a second window does not ask again');
  assert.equal(open(dir).ask({ onStart: true }).notes, null, 'nor does the next start');
});

test('after an update every version since the last one seen is shown', () => {
  const dir = profile({ [SETTING]: JSON.stringify({ seenVersion: '1.12.0' }) });
  const { versions } = open(dir).ask({ onStart: true }).notes;
  assert.equal(versions[0], version);
  assert.ok(versions.length > 1 && !versions.includes('1.12.0'), versions.join());
});

test('Help shows this version’s notes at any time and keeps nothing', () => {
  const dir = profile();
  assert.deepEqual(open(dir).ask({ onStart: false }).notes.versions, [version]);
  assert.equal(fs.existsSync(path.join(dir, SETTING)), false);
});

test('a broken setting file is not a first run', () => {
  const dir = profile({ [SETTING]: 'not json' });
  assert.deepEqual(open(dir).ask({ onStart: true }).notes.versions, [version]);
});

test('this version has its few plain points', () => {
  const entry = entryFor(read('CHANGELOG.md'), version);
  assert.ok(entry, 'CHANGELOG.md has a section for this version');
  assert.ok(entry.points.length > 0 && entry.points.every(p => p.title && p.text), 'an In short list');
});

test('the changelog ships, the page loads the window and Help has it', () => {
  assert.ok(JSON.parse(read('package.json')).build.files.includes('CHANGELOG.md'));
  const html = read('src/renderer/index.html');
  assert.match(html, /core\/whats-new\.css/);
  assert.match(html, /core\/whats-new\.js/);
  assert.match(read('src/main/index.js'), /label: 'What’s New'/);
  const { pageFile } = require('../src/main/app-pages.js');
  for (const name of ['whats-new.js', 'whats-new.css']) {
    assert.ok(fs.existsSync(pageFile(`/renderer/core/${name}`, { forWindow: true })), name);
    assert.equal(pageFile(`/renderer/core/${name}`, { forWindow: false }), null, `a tab can’t load ${name}`);
  }
});
