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
const siteWarning = require('../src/renderer/site-warning.js');
const { describeLoadFailure } = require('../src/renderer/page-loading.js');
const renderer = read('src/renderer/renderer.js');
const main = read('src/main/index.js');

/** One function of the window's script, as written there. */
function source(name) {
  const found = new RegExp(`^function ${name}\\([\\s\\S]*?^}$`, 'm').exec(renderer);
  return found ? found[0] : '';
}

const START = 'recon-app://app/renderer/startpage.html';
const BAD = 'http://scam-test.invalid/offer';
const BLOCKED = { kind: 'blocked', url: BAD, host: 'scam-test.invalid', listed: 'scam-test.invalid' };
const ASKING = { kind: 'lookalike', url: 'https://crunchyrol.com', typed: 'crunchyrol.com', suggestion: 'crunchyroll.com' };

/**
 * One tab with the window's real event and warning code. `emit` plays the messages
 * a tab sends, in whatever order they are given.
 */
function openTab(firstAddress = START) {
  const listeners = {};
  const webview = { addEventListener: (name, run) => (listeners[name] ||= []).push(run) };
  const tab = { id: 1, title: 'New Tab', url: firstAddress, webviewEl: webview };
  const shown = { bar: '' };
  const context = vm.createContext({
    siteWarning, describeLoadFailure, activeTabId: 1, URL,
    onTabNavigated: (_id, address) => { tab.url = address; tab.title = `page ${address}`; shown.bar = address; },
    onTabTitleUpdated: (_id, title) => { tab.title = title; },
    updateOmnibar: (address) => { shown.bar = address; },
    showWarning: () => {}, showLoadError: () => {}, explainDnsFailure: () => {},
    updateNavButtons: () => {}, syncThemeToWebview: () => {}, btnReload: {},
    localControl: { wire: () => {} }
  });
  vm.runInContext(['wireWebviewEvents', 'setLoadError', 'setWarning', 'showWarningName'].map(source).join('\n'), context);
  siteWarning.headingTo(tab, firstAddress);
  context.wireWebviewEvents(tab, webview);
  const emit = (name, event = {}) => (listeners[name] || []).forEach(run => run({ isMainFrame: true, ...event }));
  return {
    tab, shown, emit,
    start: (url) => emit('did-start-navigation', { url }),
    page: (url) => emit('did-navigate', { url }),
    fail: (url, errorCode = -105) => emit('did-fail-load', { validatedURL: url, errorCode, errorDescription: 'ERR' }),
    warn: (warning) => context.setWarning(tab, { ...warning }),
    /** A page that has fully arrived, as any page is before the next thing happens. */
    arrive(url) { this.start(url); this.page(url); emit('did-stop-loading'); }
  };
}

describe('Issue #75: news of an earlier page does not remove a warning', () => {
  it('keeps the scam warning when the page before it reports late (the order recorded in the app)', () => {
    const t = openTab();
    t.start(START);
    t.start(BAD);
    t.warn(BLOCKED);
    t.page(START);
    assert.equal(t.tab.warning?.url, BAD);
    assert.equal(t.shown.bar, BAD);
    assert.equal(t.tab.title, 'scam-test.invalid');
    t.emit('page-title-updated', { title: 'Recon Start' });
    assert.equal(t.tab.title, 'scam-test.invalid');
  });

  it('keeps it when even the first page’s "started" arrives after the warning', () => {
    const t = openTab();
    t.warn(ASKING);
    t.start(START);
    t.page(START);
    assert.equal(t.tab.warning?.kind, 'lookalike');
    assert.equal(t.shown.bar, ASKING.url);
  });

  it('keeps the question when a slow page arrives under it', () => {
    const t = openTab();
    t.arrive(START);
    t.start('http://slow.test/');
    t.warn(ASKING);
    t.page('http://slow.test/');
    assert.equal(t.tab.warning?.kind, 'lookalike');
    assert.equal(t.shown.bar, ASKING.url);
    assert.equal(t.tab.url, 'http://slow.test/', 'the page under it is still known');
  });

  it('keeps the question when that page fails, and keeps the failure under it', () => {
    const t = openTab();
    t.arrive(START);
    t.start('http://slow.test/');
    t.warn(ASKING);
    t.fail('http://slow.test/');
    assert.equal(t.tab.warning?.kind, 'lookalike');
    assert.equal(t.tab.loadError?.url, 'http://slow.test/');
    assert.equal(t.shown.bar, ASKING.url);
  });

  it('ignores an earlier page failing once the tab has moved on to a stopped one', () => {
    const t = openTab();
    t.start('http://slow.test/');
    t.warn(BLOCKED);
    t.fail('http://slow.test/');
    assert.equal(t.tab.warning?.kind, 'blocked');
    assert.equal(t.tab.loadError ?? null, null);
  });

  it('follows an earlier page through a redirect', () => {
    const t = openTab();
    t.arrive(START);
    t.start('http://old.test/');
    t.warn(ASKING);
    t.emit('did-redirect-navigation', { url: 'http://old.test/moved' });
    t.page('http://old.test/moved');
    assert.equal(t.tab.warning?.kind, 'lookalike');
  });

  it('treats the same address written two ways as one', () => {
    const t = openTab('https://example.com');
    t.warn(ASKING);
    t.page('https://example.com/');
    assert.equal(t.tab.warning?.kind, 'lookalike');
  });
});

describe('Issue #75: a warning still goes when the tab really goes elsewhere', () => {
  for (const warning of [ASKING, BLOCKED]) {
    it(`${warning.kind}: a page that starts afterwards removes it`, () => {
      const t = openTab();
      t.arrive(START);
      t.warn(warning);
      t.arrive('http://elsewhere.test/');
      assert.equal(t.tab.warning, null);
      assert.equal(t.shown.bar, 'http://elsewhere.test/');
    });
  }

  it('removes it when the page under it is loaded again', () => {
    const t = openTab();
    t.arrive('http://under.test/');
    t.warn(ASKING);
    t.arrive('http://under.test/');
    assert.equal(t.tab.warning, null);
  });

  it('excuses an earlier load once only', () => {
    const t = openTab();
    t.start('http://slow.test/');
    t.warn(ASKING);
    t.page('http://slow.test/');
    t.arrive('http://slow.test/');
    assert.equal(t.tab.warning, null);
  });

  it('forgets loads that ended without a page', () => {
    const t = openTab();
    t.start('http://dropped.test/');
    t.emit('did-stop-loading');
    t.warn(ASKING);
    t.arrive('http://dropped.test/');
    assert.equal(t.tab.warning, null);
  });

  it('still shows a new failure, which takes the question’s place', () => {
    const t = openTab();
    t.arrive(START);
    t.warn(ASKING);
    t.start('http://broken.test/');
    t.fail('http://broken.test/');
    assert.equal(t.tab.warning, null);
    assert.equal(t.tab.loadError?.url, 'http://broken.test/');
  });
});

describe('Issue #75: every tab notes its first page', () => {
  it('does so when a tab is opened and when a sleeping one wakes', () => {
    assert.match(source('createTab'), /siteWarning\.headingTo\(tabData, url\);[^\n]*\n\s*wireWebviewEvents\(tabData, webviewEl\);/);
    assert.match(source('wakeTab'), /siteWarning\.headingTo\(tab, wakeUrl\);\n  wireWebviewEvents\(tab, webviewEl\);/);
  });
});

describe('Issue #75: no page can load before the list of bad sites is read', () => {
  const startup = main.slice(main.indexOf('const startup = app.whenReady()'), main.indexOf("app.on('second-instance'"));

  it('reads it, and filters requests, before the first window is made', () => {
    const order = ['badSites.load();', 'setupDefaultSession();', 'createWindow();'].map(step => startup.indexOf(step));
    assert.ok(order.every(at => at > 0), String(order));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.doesNotMatch(startup.slice(0, order[0]), /createWindow\(|openWindow\(|loadURL\(/);
  });

  it('reads it all at once, with nothing to wait for', () => {
    const load = /^  load\(\) \{[\s\S]*?^  \}$/m.exec(read('src/main/bad-sites.js'))[0];
    assert.match(load, /fs\.readFileSync\(/);
    assert.doesNotMatch(load, /await |\.then\(|readFile\(/);
  });

  it('makes every later way of opening a window wait for that start', () => {
    assert.match(main, /app\.on\('second-instance'[\s\S]{0,120}startup\.then\(/);
    assert.match(main, /app\.on\('activate'[\s\S]{0,80}startup\.then\(/);
  });
});
