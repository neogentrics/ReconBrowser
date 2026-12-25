// Making Recon Browser the default browser, and saying truthfully whether it is (issue 56)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createDefaultBrowser } = createRequire(import.meta.url)('../src/main/default-browser.js');
const exe = 'C:\\Apps\\Recon Browser\\Recon Browser.exe';

function make({ platform = 'win32', handlers = {}, env = {}, everyone = false } = {}) {
  const calls = [];
  const app = {
    getApplicationInfoForProtocol: async (url) => {
      if (!(url in handlers)) throw new Error('nothing handles it');
      return { path: handlers[url] };
    },
    isDefaultProtocolClient: (p) => { calls.push(['is', p]); return true; },
    setAsDefaultProtocolClient: (p) => { calls.push(['set', p]); return true; }
  };
  const shell = { openExternal: async (url) => { calls.push(['open', url]); } };
  const forEveryone = async () => everyone;
  return { ...createDefaultBrowser({ app, shell, platform, execPath: exe, env, forEveryone }), calls };
}

test('Windows: it is the default only when both addresses open with this program', async () => {
  const edge = 'C:\\Edge\\msedge.exe';
  assert.equal(await make({ handlers: { 'http://': exe, 'https://': exe.toUpperCase() } }).status(), true);
  assert.equal(await make({ handlers: { 'http://': exe, 'https://': edge } }).status(), false);
  assert.equal(await make({ handlers: {} }).status(), false);
});

test('Windows: the button opens Default apps and writes nothing', async () => {
  for (const [everyone, whose] of [[false, 'registeredAppUser'], [true, 'registeredAppMachine']]) {
    const browser = make({ everyone });
    assert.equal(await browser.set(), 'settings');
    assert.deepEqual(browser.calls, [['open', `ms-settings:defaultapps?${whose}=ReconBrowser`]]);
  }
});

test('Windows: the portable copy says to install instead', async () => {
  const browser = make({ env: { PORTABLE_EXECUTABLE_FILE: 'D:\\ReconBrowser-Portable.exe' } });
  assert.equal(await browser.set(), 'portable');
  assert.deepEqual(browser.calls, []);
});

test('macOS and Linux set it themselves, as before', async () => {
  const browser = make({ platform: 'linux' });
  assert.equal(await browser.set(), 'done');
  assert.equal(await browser.status(), true);
  assert.deepEqual(browser.calls, [['set', 'http'], ['set', 'https'], ['is', 'http']]);
});
