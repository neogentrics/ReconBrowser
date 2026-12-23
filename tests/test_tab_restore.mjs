import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-session-'));
after(() => fs.rmSync(folder, { recursive: true, force: true }));

const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? { app: { getPath: () => folder } } : load.call(this, request, ...rest);
};
const { HistoryManager } = require('../src/main/history.js');
Module._load = load;
const { SessionStore } = require('../src/main/session.js');

let count = 0;
const newFile = () => path.join(folder, `session-${count++}.json`);
const store = (file = newFile(), allowed = () => true) => {
  const made = new SessionStore({ file, allowed, address: (url) => (url.startsWith('data:') ? null : url) });
  made.start();
  return made;
};
const tab = (url, more = {}) => ({ url, title: url, containerId: 'default', workspaceId: 'default', ...more });
const saved = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const urls = (file) => saved(file).windows.map(win => win.tabs.map(t => t.url));

describe('Reopening tabs', () => {
  it('keeps each window’s tabs, never private or Claude ones, and reads them back', () => {
    const file = newFile();
    const first = store(file);
    first.update(1, [tab('https://a.example/', { pinned: true }), tab('https://secret.example/', { containerId: 'ephemeral' }),
      tab('https://claude.example/', { containerId: 'claude' }), tab('data:text/html,x'), tab('https://b.example/', { active: true })]);
    first.update(2, [tab('https://c.example/')]);
    assert.deepEqual(urls(file), [['https://a.example/', 'https://b.example/'], ['https://c.example/']]);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /secret|claude\.example/);

    const next = store(file);
    next.claim(10);
    next.claim(11);
    assert.equal(next.waiting, null);
    assert.deepEqual(next.tabsFor(10).map(t => [t.url, t.pinned, t.active]), [['https://a.example/', true, false], ['https://b.example/', false, true]]);
    assert.deepEqual(next.tabsFor(11).map(t => t.url), ['https://c.example/']);
    assert.deepEqual(next.tabsFor(12), []);
  });

  it('writes nothing until the browser has really started', () => {
    const file = newFile();
    const second = new SessionStore({ file, allowed: () => true, address: (url) => url });
    second.update(1, [tab('https://a.example/')]);
    second.write();
    assert.equal(fs.existsSync(file), false);
  });

  it('forgets a window closed by itself, keeps the last one, and keeps all while quitting', () => {
    const file = newFile();
    const open = store(file);
    open.update(1, [tab('https://a.example/')]);
    open.update(2, [tab('https://b.example/')]);
    open.closed(1, { last: false });
    assert.deepEqual(urls(file), [['https://b.example/']]);
    open.closed(2, { last: true });
    assert.deepEqual(urls(file), [['https://b.example/']]);
    open.claim(3); // a new window, as on a Mac, takes it
    assert.deepEqual(open.tabsFor(3).map(t => t.url), ['https://b.example/']);

    open.update(4, [tab('https://c.example/')]);
    open.quitting = true;
    open.closed(3, { last: false });
    open.closed(4, { last: true });
    assert.deepEqual(urls(file), [['https://b.example/'], ['https://c.example/']]);
  });

  it('keeps nothing of a last window whose last tab was closed', () => {
    const file = newFile();
    const open = store(file);
    open.update(1, [tab('https://a.example/')]);
    open.update(1, []);
    open.closed(1, { last: true });
    assert.deepEqual(saved(file).windows, []);
  });

  it('keeps nothing while switched off, and remembers that it is off', () => {
    const file = newFile();
    const open = store(file);
    open.update(1, [tab('https://a.example/')]);
    open.setReopen(false);
    assert.deepEqual(saved(file), { version: 1, reopen: false, windows: [] });
    const next = store(file);
    assert.equal(next.reopen, false);
    assert.equal(next.waiting, null);
    open.setReopen(true); // the window is still open, so it is kept again
    assert.deepEqual(urls(file), [['https://a.example/']]);
  });

  it('keeps and reopens nothing when History does not keep what is visited', () => {
    const file = newFile();
    let allowed = true;
    const open = store(file, () => allowed);
    open.update(1, [tab('https://a.example/')]);
    allowed = false;
    open.refresh();
    assert.deepEqual(saved(file).windows, []);

    // Left over from before the History settings changed: dropped at the next start
    allowed = true;
    open.refresh();
    const next = store(file, () => false);
    assert.equal(next.waiting, null);
    assert.deepEqual(saved(file).windows, []);
  });

  it('starts fresh when the file is damaged', () => {
    const file = newFile();
    fs.writeFileSync(file, '{"windows": [');
    assert.equal(store(file).waiting, null);
  });

  it('follows History: what it leaves out, and whether it keeps anything between runs', () => {
    const history = new HistoryManager();
    const kept = (url) => history.keptAddress(url);
    assert.equal(history.keepsBetweenRuns(), true);
    assert.equal(kept('https://a.example/x?y=1'), 'https://a.example/x?y=1');
    assert.equal(kept('recon-app://app/renderer/startpage.html'), 'recon-app://app/renderer/startpage.html');
    for (const url of ['data:text/html,x', 'about:blank', 'blob:https://a.example/1', 'javascript:1', 'junk']) assert.equal(kept(url), null, url);

    history.setSettings({ searches: false, exceptions: ['bank.example'] });
    assert.equal(kept('https://duckduckgo.com/?q=private'), null);
    assert.equal(kept('https://www.bank.example/account'), null);
    assert.equal(kept('recon-app://app/renderer/gemini-viewer.html?url=gemini%3A%2F%2Fbank.example%2F'), null);
    assert.equal(kept('https://a.example/'), 'https://a.example/');

    history.setSettings({ keepDays: -1 });
    assert.equal(history.keepsBetweenRuns(), false);
    history.setSettings({ keepDays: 0, exit: { history: true } });
    assert.equal(history.keepsBetweenRuns(), false);
    history.setSettings({ exit: { history: false }, enabled: false });
    assert.equal(history.keepsBetweenRuns(), false);
  });
});
