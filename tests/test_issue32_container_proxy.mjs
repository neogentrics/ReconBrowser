import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-proxy-'));

// A stand-in for Electron: sessions that record what they are told
const sessions = new Map();
let answers = {};
let ready = true;
const fakeSession = (key) => {
  const ses = {
    calls: [], config: null,
    setProxy: async (config) => {
      if (config.proxyRules && answers.rejects?.(config.proxyRules)) throw new Error('bad rules');
      ses.config = config; ses.calls.push(['setProxy', config]);
    },
    // As in Chromium, a blocked session answers with nothing
    resolveProxy: async (url) => (ses.config?.proxyRules?.startsWith('blocked:') ? ''
      : answers.resolve?.(ses.config, url) ?? 'PROXY p:1'),
    closeAllConnections: async () => { ses.calls.push(['closeAllConnections']); }
  };
  return ses;
};
const electron = {
  app: { getPath: () => dir },
  session: {
    fromPartition: (key) => {
      if (!ready) throw new Error('Session can only be received when app is ready');
      if (!sessions.has(key)) sessions.set(key, fakeSession(key));
      return sessions.get(key);
    }
  }
};

const load = Module._load;
let ContainerManager;
before(() => {
  Module._load = function (request, ...rest) {
    return request === 'electron' ? electron : load.call(this, request, ...rest);
  };
  ({ ContainerManager } = require('../src/main/containers.js'));
});
after(() => {
  Module._load = load;
  fs.rmSync(dir, { recursive: true, force: true });
});

const saved = (containers) => {
  const file = path.join(dir, `c-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(containers.map(([id, proxy]) => ({ id, name: id, proxy }))));
  sessions.clear();
  answers = {};
  return new ContainerManager(file);
};
const rulesOf = (key) => sessions.get(key)?.config;
const BOX = 'persist:recon_container_';

describe('Issue #32: saved proxies are applied once the app is ready', () => {
  it('touches no session while the app is still starting', () => {
    ready = false;
    try {
      saved([['default', ''], ['tor', 'socks5://127.0.0.1:9050']]);
      assert.equal(sessions.size, 0);
    } finally { ready = true; }
  });

  it('applies each saved proxy and leaves other containers alone', async () => {
    const manager = saved([['default', ''], ['tor', 'socks5://127.0.0.1:9050'], ['plain', '  '], ['web', 'http://127.0.0.1:8080']]);
    await manager.applyAllProxies();
    // Besides those two, only the trial session each setting is checked on
    assert.deepEqual([...sessions.keys()].filter(k => k !== 'recon_proxy_trial').sort(), [BOX + 'tor', BOX + 'web']);
    assert.deepEqual(rulesOf(BOX + 'tor'), { mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:9050' });
    assert.equal(sessions.get(BOX + 'tor').calls.at(-1)[0], 'closeAllConnections');
  });

  it('is done before the first window opens, and before a saved container is returned', () => {
    const main = read('src/main/index.js');
    const startup = main.slice(main.indexOf('const startup = app.whenReady()'));
    const apply = startup.indexOf('await containerManager.applyAllProxies();');
    assert.ok(apply > -1 && apply < startup.indexOf('createWindow();'));
    assert.match(main, /'containers:save', async[\s\S]{0,120}await containerManager\.proxiesApplied\(\);/);
  });
});

describe('Issue #32: a proxy setting never ends in a direct connection', () => {
  it('uses the system setting, not "direct", when a proxy is removed or absent', async () => {
    const manager = saved([['work', 'http://127.0.0.1:8080']]);
    await manager.applyAllProxies();
    manager.saveContainer({ id: 'work', name: 'Work', proxy: '' });
    await manager.proxiesApplied();
    assert.deepEqual(rulesOf(BOX + 'work'), { mode: 'system' });
  });

  it('blocks a setting that would let some requests go direct', async () => {
    const manager = saved([['half', 'https=127.0.0.1:8080']]);
    answers.resolve = (config, url) => (config.proxyRules.startsWith('https=') && url.startsWith('http:') ? 'DIRECT' : 'PROXY p:1');
    await manager.applyAllProxies();
    assert.match(rulesOf(BOX + 'half').proxyRules, /^blocked:/);
  });

  it('blocks a setting Electron rejects', async () => {
    const manager = saved([['bad', 'rubbish']]);
    answers.rejects = (rules) => rules === 'rubbish';
    await manager.applyAllProxies();
    assert.match(rulesOf(BOX + 'bad').proxyRules, /^blocked:/);
  });

  it('finishes changes in the order they were made', async () => {
    const manager = saved([['work', '']]);
    manager.saveContainer({ id: 'work', name: 'Work', proxy: 'http://127.0.0.1:1111' });
    manager.saveContainer({ id: 'work', name: 'Work', proxy: 'http://127.0.0.1:2222' });
    await manager.proxiesApplied();
    assert.equal(rulesOf(BOX + 'work').proxyRules, 'http://127.0.0.1:2222');
  });

  it('tells the user when a proxy setting cannot be used', () => {
    const { describeLoadFailure } = require('../src/renderer/page-loading.js');
    assert.match(describeLoadFailure({ errorCode: -336, isMainFrame: true }).reason, /proxy.*can’t be used/);
  });

  it('no longer claims proxy authentication in the README', () => {
    assert.doesNotMatch(read('README.md'), /custom authentication/);
  });
});
