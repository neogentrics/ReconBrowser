import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { needsAppToken, withAppToken, followHost, cleanUserAgent } = require('../src/main/user-agent.js');
const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8');

const CLEAN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';

// A stand-in for a tab: it records what it was told, in order
function fakeTab() {
  const handlers = {};
  const tab = {
    agent: CLEAN,
    loaded: [],
    hints: true,
    attached: false,
    setUserAgent(value) { tab.agent = value; },
    loadURL(url) { tab.loaded.push([url, tab.agent, tab.hints]); return Promise.resolve(); },
    debugger: {
      isAttached: () => tab.attached,
      attach() { tab.attached = true; },
      detach() { tab.attached = false; tab.hints = true; },
      async sendCommand(method, params) {
        assert.equal(method, 'Emulation.setUserAgentOverride');
        assert.deepEqual(Object.keys(params), ['userAgent'], 'the agent alone, no brand hints');
        tab.hints = false;
      }
    },
    on(name, fn) { handlers[name] = fn; },
    fire(name, ...args) { handlers[name](...args); }
  };
  return tab;
}

describe('Google sign-in: the page is told what this browser is', () => {
  it('adds only the app name and version to the clean Chrome user agent', () => {
    assert.equal(withAppToken(CLEAN, '1.11.1'), `${CLEAN} ReconBrowser/1.11.1`);
    // and never doubles it up
    assert.equal(withAppToken(withAppToken(CLEAN, '1.11.1'), '1.11.2'), `${CLEAN} ReconBrowser/1.11.2`);
    assert.doesNotMatch(withAppToken(CLEAN, '1.11.1'), /Electron/);
  });

  it('applies to Google sign-in over https, and to no other address', () => {
    assert.equal(needsAppToken('https://accounts.google.com/signin/v2/identifier'), true);
    for (const other of ['https://www.google.com/', 'https://example.com/', 'http://accounts.google.com/',
      'https://accounts.google.com.evil.example/', 'https://evil.example/accounts.google.com', 'not a url', '']) {
      assert.equal(needsAppToken(other), false, other);
    }
  });

  it('is in place before the page is asked for, however the tab is sent there', async () => {
    const tab = fakeTab();
    followHost(tab, { cleanAgent: CLEAN, version: '1.11.1' });
    await tab.loadURL('https://accounts.google.com/');
    assert.equal(tab.loaded[0][1], `${CLEAN} ReconBrowser/1.11.1`, 'address bar, bookmark or first load');
    assert.equal(tab.loaded[0][2], false, 'and without Chromium\'s own brand hints');
    await tab.loadURL('https://example.com/');
    assert.equal(tab.loaded[1][1], CLEAN, 'another site gets the clean one back');
    assert.equal(tab.loaded[1][2], true, 'with its hints back');
    assert.equal(tab.attached, false);
    tab.fire('will-navigate', {}, 'https://accounts.google.com/x');
    assert.equal(tab.agent, `${CLEAN} ReconBrowser/1.11.1`, 'a link');
    tab.fire('will-navigate', {}, 'https://example.com/');
    tab.fire('will-redirect', {}, 'https://accounts.google.com/y');
    assert.equal(tab.agent, `${CLEAN} ReconBrowser/1.11.1`, 'a redirect');
  });

  it('catches going back to the page as it starts, and ignores frames and in-page moves', () => {
    const tab = fakeTab();
    followHost(tab, { cleanAgent: CLEAN, version: '1.11.1' });
    tab.fire('did-start-navigation', { isMainFrame: false, isSameDocument: false, url: 'https://accounts.google.com/' });
    assert.equal(tab.agent, CLEAN);
    tab.fire('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: 'https://accounts.google.com/' });
    assert.equal(tab.agent, CLEAN);
    tab.fire('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'https://accounts.google.com/' });
    assert.equal(tab.agent, `${CLEAN} ReconBrowser/1.11.1`);
  });

  it('only changes the agent when the address moves between the two', async () => {
    const tab = fakeTab();
    let calls = 0;
    const set = tab.setUserAgent;
    tab.setUserAgent = (v) => { calls += 1; set(v); };
    followHost(tab, { cleanAgent: CLEAN, version: '1.11.1' });
    for (const url of ['https://a.example/', 'https://b.example/', 'https://c.example/']) await tab.loadURL(url);
    assert.equal(calls, 0);
    await tab.loadURL('https://accounts.google.com/a');
    await tab.loadURL('https://accounts.google.com/b');
    assert.equal(calls, 1);
  });

  it('leaves the clean user agent for every other site as it was (issue #10)', () => {
    assert.match(main, /app\.userAgentFallback = cleanUserAgent\(app\.userAgentFallback\)/);
    assert.equal(cleanUserAgent(CLEAN), CLEAN);
  });

  it('is wired to every tab and popup, with the cleaned agent and this version', () => {
    assert.match(main, /followHost\(contents, \{ cleanAgent: app\.userAgentFallback, version: app\.getVersion\(\) \}\)/);
    assert.match(main, /getType\(\) === 'webview' \|\| contents\.getType\(\) === 'window'/);
  });
});
