// The Start page: tiles for the sites visited and the bookmarks, and a status line that says only what is true now.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-start-'));
after(() => fs.rmSync(userData, { recursive: true, force: true }));
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? { app: { getPath: () => userData } } : load.call(this, request, ...rest);
};
const { HistoryManager } = require('../src/main/history.js');
Module._load = load;

const visit = (manager, url, timestamp, title = '') => {
  const all = manager.load();
  all.push({ id: String(all.length + 1), url, title, timestamp });
  manager.save(all);
};

test('the Start page offers the sites visited last and visited most, one tile for each site, never searches', () => {
  const history = new HistoryManager();
  const now = Date.now();
  for (let i = 0; i < 5; i++) visit(history, `https://www.news.example/story/${i}`, now - 1000 * i, 'News');
  visit(history, 'https://recipes.example/pasta', now + 10, 'Pasta');
  visit(history, 'https://docs.example/a', now - 5000, 'Docs');
  visit(history, 'https://duckduckgo.com/?q=secret+thing', now - 1);
  visit(history, 'ftp://files.example/x', now - 2);
  visit(history, 'about:blank', now - 3);
  const tiles = history.startTiles({ limit: 2 });
  assert.equal(tiles.enabled, true);
  assert.deepEqual(tiles.recent.map(t => t.host), ['recipes.example', 'news.example'], 'the last visited first, without the www');
  assert.deepEqual(tiles.recent.map(t => t.url), ['https://recipes.example/', 'https://www.news.example/'], 'a tile opens the site’s home page');
  assert.deepEqual(tiles.top.map(t => t.host), ['docs.example'], 'most visited leaves out what recent already shows');
  assert.ok(![...tiles.recent, ...tiles.top].some(t => /duckduckgo|files\.example|blank/.test(t.host + t.url)), 'no searches and no other kinds of address');
});

test('with history off there are no tiles, and nothing from before is shown', () => {
  const history = new HistoryManager();
  visit(history, 'https://kept.example/', Date.now());
  history.setSettings({ enabled: false });
  assert.deepEqual(history.startTiles(), { enabled: false, recent: [], top: [] });
});

test('only the window can ask for the tiles, and the Start page is handed them as plain data', () => {
  assert.match(read('src/main/index.js'), /ipcMain\.handle\('history:start-tiles'/);
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /async function pushStartPageData\(/);
  assert.match(renderer, /window\.applyReconStartData\(\$\{JSON\.stringify\(data\)\}\)/);
});

test('the page builds its tiles from text, only for http and https, and hides a section with nothing in it', () => {
  const page = read('src/renderer/startpage.html');
  const script = page.slice(page.indexOf('function tile(site)'), page.indexOf('// Handed in by the browser window'));
  assert.doesNotMatch(script, /innerHTML/, 'nothing from the history or the bookmarks becomes markup');
  assert.match(script, /\^https\?:/);
  // Run it against a tiny document
  const made = [];
  const element = (tag) => {
    const el = { tag, children: [], dataset: {}, attrs: {}, set textContent(v) { this.text = v; }, get textContent() { return this.text; }, setAttribute(k, v) { this.attrs[k] = v; }, append(...kids) { this.children.push(...kids); }, replaceChildren(...kids) { this.children = kids; }, hidden: true };
    made.push(el);
    return el;
  };
  const sections = {};
  const document = { createElement: element, getElementById: (id) => (sections[id] ||= element('x')) };
  const context = vm.createContext({ document });
  vm.runInContext(`${script}\nthis.fillTiles = fillTiles;`, context);
  context.fillTiles('recent-section', 'recent-grid', [
    { url: 'https://a.example/', host: 'a.example', title: '<img src=x onerror=alert(1)>' },
    { url: 'javascript:alert(1)', host: 'bad', title: 'bad' },
    { url: 'file:///etc/passwd', host: 'bad', title: 'bad' },
    { url: 'http://b.example/', host: 'b.example', title: '' }
  ]);
  const grid = sections['recent-grid'].children;
  assert.equal(grid.length, 2, 'the two that are not web addresses are left out');
  assert.equal(grid[0].href, 'https://a.example/');
  assert.equal(grid[0].children[1].text, '<img src=x onerror=alert(1)>', 'shown as the text it is');
  assert.equal(sections['recent-section'].hidden, false);
  context.fillTiles('recent-section', 'recent-grid', []);
  assert.equal(sections['recent-section'].hidden, true, 'a section with nothing is hidden');
});

test('the status line says only what is true now, and the removed claims are gone', () => {
  const page = read('src/renderer/startpage.html');
  assert.doesNotMatch(page, /Zero Telemetry|Ultra|Bloat-free|Privacy-hardened|btn-stat-speed/);
  for (const words of ['Shields are on', 'Shields are paused', 'Secure DNS is on', 'Secure DNS is off', 'blocked this session']) assert.ok(page.includes(words), words);
  assert.match(page, /RECON_ACTION:OPEN_PRIVACY_SETTINGS/);
  assert.doesNotMatch(read('src/renderer/renderer.js'), /RECON_ACTION:(TOGGLE|SHOW)_/);
});

test('every icon at the right end of the address bar says what it does, and the shield counter says what it counts', () => {
  const html = read('src/renderer/index.html');
  for (const id of ['btn-reader-view', 'btn-read-aloud', 'btn-archive-page', 'btn-clip-research', 'btn-audio-grabber', 'btn-toggle-companion-rail', 'btn-spotlight']) {
    const tag = html.match(new RegExp(`<button id="${id}"[^>]*>`))[0];
    assert.match(tag, /title="[^"]{12,}"/, id);
    assert.match(tag, /aria-label="[^"]{4,}"/, id);
  }
  // The Share button’s words come from the Claude link code, which sets its title
  assert.match(read('src/renderer/local-control.js'), /title: 'Share this tab \(Claude link\)/);
  assert.match(read('src/renderer/renderer.js'), /Shields: on, \$\{count\} blocked on this page/);
});
