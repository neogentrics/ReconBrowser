import { describe, it, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-history-'));
after(() => fs.rmSync(userData, { recursive: true, force: true }));

// The real module, with a stand-in for Electron's app
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? { app: { getPath: () => userData } } : load.call(this, request, ...rest);
};
const { HistoryManager, recordableAddress } = require('../src/main/history.js');
Module._load = load;

const renderer = path.join(root, 'src/renderer');
const internalDirs = [renderer, userData];
const page = (name) => pathToFileURL(path.join(renderer, name)).href;
const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8');

describe('Issue #15: what history keeps', () => {
  it('skips the browser’s own pages and files', () => {
    for (const url of [page('history.html'), page('startpage.html'), page('gemini-viewer.html') + '?url=gemini%3A%2F%2Fa',
      pathToFileURL(path.join(userData, 'archive-view', 'a.mhtml')).href,
      'about:blank', 'about:history', 'data:text/html,x', 'chrome://gpu', 'devtools://devtools/x', 'blob:https://a.example/1', '', 'junk']) {
      assert.equal(recordableAddress(url, internalDirs), null, url);
    }
  });

  it('keeps websites and the user’s own local files, even with look-alike names', () => {
    for (const url of ['https://a.example/history.html', 'https://a.example/startpage.html', 'http://a.example/?next=gemini-viewer.html',
      pathToFileURL(path.join(os.tmpdir(), 'notes', 'history.html')).href, pathToFileURL(renderer + '-copy/page.html').href]) {
      assert.deepEqual(recordableAddress(url, internalDirs), { url, challenge: false }, url);
    }
  });

  it('takes one-time bot-check tokens out and keeps the rest', () => {
    assert.deepEqual(recordableAddress('https://a.example/p?id=7&__cf_chl_rt_tk=abc-123&q=a%20b#s'),
      { url: 'https://a.example/p?id=7&q=a%20b#s', challenge: true });
    assert.deepEqual(recordableAddress('https://a.example/p?__cf_chl_tk=x&__cf_chl_f_tk=y'), { url: 'https://a.example/p', challenge: true });
  });

  it('skips bot-check pages', () => {
    assert.equal(recordableAddress('https://a.example/cdn-cgi/challenge-platform/h/g'), null);
    assert.equal(recordableAddress('https://www.google.com/sorry/index?continue=x&q=longtoken'), null);
    assert.ok(recordableAddress('https://www.google.com/search?q=sorry'));
    assert.ok(recordableAddress('https://notgoogle.example/sorry/'));
  });
});

describe('Issue #15: visits and titles', () => {
  let history;
  let now = 1_000_000_000_000;
  const later = (ms) => { now += ms; mock.timers.setTime(now); };
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ['Date'], now });
    fs.rmSync(path.join(userData, 'recon_history.json'), { force: true });
    history = new HistoryManager({ internalDirs });
  });

  it('stores nothing for an internal page', () => {
    assert.equal(history.add({ url: page('history.html'), title: 'History' }), null);
    assert.equal(history.getAll().length, 0);
  });

  it('collapses a bot check into one visit, even a slow one, titled by the real page', () => {
    history.add({ url: 'https://a.example/p?id=7', title: 'Just a moment...' });
    later(60_000); // the person solves the check
    history.add({ url: 'https://a.example/p?id=7&__cf_chl_rt_tk=abc', title: '' });
    later(500);
    history.add({ url: 'https://a.example/p?id=7', title: '' });
    assert.equal(history.setTitle('https://a.example/p?id=7', 'Guarded Article'), true);
    assert.deepEqual(history.getAll().map(i => [i.url, i.title]), [['https://a.example/p?id=7', 'Guarded Article']]);
  });

  it('gives a new visit the title the page sets, and leaves later changes alone', () => {
    history.add({ url: 'https://a.example/', title: 'https://a.example/' });
    later(300);
    assert.equal(history.setTitle('https://a.example/', 'Real Title'), true);
    later(60_000);
    assert.equal(history.setTitle('https://a.example/', '(1) new message'), false);
    assert.equal(history.getAll()[0].title, 'Real Title');
  });

  it('still records going back to the same page later', () => {
    history.add({ url: 'https://a.example/', title: 'A' });
    later(5000);
    history.add({ url: 'https://a.example/', title: 'A' });
    assert.equal(history.getAll().length, 2);
  });

  it('is wired to the app’s folders, titles, and main-frame moves only', () => {
    assert.match(main, /internalDirs: \[path\.join\(__dirname, '\.\.\/renderer'\), app\.getPath\('userData'\)\]/);
    assert.match(main, /'did-navigate-in-page', \(event, url, isMainFrame\) => \{\s*if \(!isMainFrame\) return;/);
    assert.match(main, /'page-title-updated'[\s\S]{0,80}historyManager\.setTitle\(contents\.getURL\(\), title\)/);
  });
});

describe('History settings', () => {
  const fresh = () => {
    for (const name of ['recon_history.json', 'recon_history_settings.json']) fs.rmSync(path.join(userData, name), { force: true });
    return new HistoryManager();
  };
  const visit = (manager, url) => manager.add({ url, title: url });

  it('start as the browser behaved before there were any', () => {
    assert.deepEqual(fresh().getSettings(), { enabled: true, searches: true, keepDays: 0, maxEntries: 5000, exceptions: [], exit: { history: false, cookies: false, cache: false } });
  });

  it('off stops recording and leaves what is there', () => {
    const manager = fresh();
    assert.ok(visit(manager, 'https://a.example/'));
    manager.setSettings({ enabled: false });
    assert.equal(visit(manager, 'https://b.example/'), null);
    assert.deepEqual(manager.getAll().map(e => e.url), ['https://a.example/']);
  });

  it('can leave out searches', () => {
    const manager = fresh();
    manager.setSettings({ searches: false });
    for (const url of ['https://duckduckgo.com/?q=owls', 'https://www.google.com/search?q=owls', 'https://www.bing.com/search?q=owls']) assert.equal(visit(manager, url), null, url);
    assert.ok(visit(manager, 'https://shop.example/search?q=owls'));
  });

  it('leaves out the sites on the list, and their subdomains', () => {
    const manager = fresh();
    manager.setSettings({ exceptions: ['https://www.Bank.example/login', 'clinic.example', ''] });
    assert.deepEqual(manager.getSettings().exceptions, ['bank.example', 'clinic.example']);
    assert.equal(visit(manager, 'https://online.bank.example/a'), null);
    assert.equal(visit(manager, 'https://clinic.example/'), null);
    assert.ok(visit(manager, 'https://notclinic.example/'));
  });

  it('removes what is older than the time chosen', () => {
    const manager = fresh();
    const now = Date.now(), day = 86400000;
    manager.save([{ id: 'a', url: 'https://new.example/', timestamp: now - 6 * day }, { id: 'b', url: 'https://old.example/', timestamp: now - 8 * day }]);
    manager.setSettings({ keepDays: 7 });
    assert.deepEqual(manager.getAll().map(e => e.id), ['a']);
    assert.equal(manager.prune(now + 2 * day), 1, 'and again as time passes');
    assert.deepEqual(manager.getAll(), []);
  });

  it('keeps no more than the number chosen, newest first', () => {
    const manager = fresh();
    manager.save(Array.from({ length: 1200 }, (_, i) => ({ id: String(i), url: `https://a.example/${i}`, timestamp: Date.now() - i })));
    manager.setSettings({ maxEntries: 1000 });
    assert.equal(manager.getAll().length, 1000);
    assert.equal(manager.getAll()[0].id, '0');
  });

  it('knows when history goes at closing', () => {
    const manager = fresh();
    assert.equal(manager.clearsOnExit(), false);
    manager.setSettings({ keepDays: -1 });
    assert.equal(manager.clearsOnExit(), true);
    manager.setSettings({ keepDays: 0, exit: { history: true } });
    assert.equal(manager.clearsOnExit(), true);
  });

  it('are kept between launches, and one change to what closing clears keeps the others', () => {
    const manager = fresh();
    manager.setSettings({ exit: { cookies: true } });
    manager.setSettings({ exit: { history: true } });
    assert.deepEqual(new HistoryManager().getSettings().exit, { history: true, cookies: true, cache: false });
  });

  it('ignore values that are not choices', () => {
    const manager = fresh();
    manager.setSettings({ keepDays: 3, maxEntries: -1, enabled: 'no' });
    assert.equal(manager.getSettings().keepDays, 0);
    assert.equal(manager.getSettings().maxEntries, 5000);
    assert.equal(manager.getSettings().enabled, true);
  });
});

describe('Clearing history by range', () => {
  const day = 86400000;
  const withVisits = () => {
    fs.rmSync(path.join(userData, 'recon_history_settings.json'), { force: true });
    const manager = new HistoryManager();
    manager.save([3, 20, 40].map(age => ({ id: String(age), url: `https://a.example/${age}`, timestamp: Date.now() - age * day })));
    return manager;
  };

  it('"last 4 weeks" leaves what is older than four weeks', () => {
    const manager = withVisits();
    manager.clear('4w');
    assert.deepEqual(manager.getAll().map(e => e.id), ['40']);
  });

  it('a range it does not know deletes nothing', () => {
    const manager = withVisits();
    assert.throws(() => manager.clear('fortnight'), /Unknown history range/);
    assert.equal(manager.getAll().length, 3);
  });

  it('knows every range the History tab and Settings offer', () => {
    for (const file of ['history.html', 'index.html']) {
      const source = fs.readFileSync(path.join(renderer, file), 'utf8');
      const select = source.match(/<select id="(?:select-clear-range|history-now-range)"[\s\S]*?<\/select>/)[0];
      for (const [, range] of select.matchAll(/value="([^"]+)"/g)) assert.doesNotThrow(() => withVisits().clear(range), `${file}: ${range}`);
    }
  });
});
