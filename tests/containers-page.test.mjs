// Containers: sites kept for a container, the proxy fields, what the page says, and the two faults found while checking it.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-cont-'));
after(() => fs.rmSync(userData, { recursive: true, force: true }));

const rules = require('../src/renderer/container-rules.js');

// Sessions that remember what was asked of them, one for each partition
const sessions = new Map();
let fetchFails = false;
const fakeSession = () => {
  const ses = {
    proxy: null, fetched: [], cleared: [],
    async setProxy(config) { ses.proxy = config; },
    async resolveProxy() { return ses.proxy?.proxyRules === 'blocked://proxy-unusable' ? '' : (ses.proxy?.proxyRules?.startsWith('bad') ? '' : 'SOCKS5 127.0.0.1:9'); },
    async closeAllConnections() {},
    async fetch(url, options) { ses.fetched.push([url, options.method]); if (fetchFails) throw new Error('net::ERR_PROXY_CONNECTION_FAILED'); },
    async clearStorageData() { ses.cleared.push('storage'); },
    async clearCache() { ses.cleared.push('cache'); },
    async clearAuthCache() { ses.cleared.push('auth'); }
  };
  return ses;
};
const electron = {
  app: { getPath: () => userData },
  session: { fromPartition: (name) => sessions.get(name) || sessions.set(name, fakeSession()).get(name) }
};
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};
after(() => { Module._load = load; });
const { ContainerManager } = require('../src/main/containers.js');
const manager = () => new ContainerManager(path.join(userData, `${Math.random().toString(36).slice(2)}.json`), { settleMs: 50 });

test('a site is read from what was typed, and only websites are accepted', () => {
  assert.deepEqual(rules.cleanSites('https://www.Mail.example.com/inbox, bank.example\n bank.example  nonsense about:blank file:///etc/passwd'),
    ['mail.example.com', 'bank.example']);
});

test('a kept site covers its subdomains, the most exact entry wins, and look-alike names do not match', () => {
  const list = [{ id: 'work', sites: ['example.com'] }, { id: 'bank', sites: ['pay.example.com'] }];
  assert.equal(rules.assignedContainer(list, 'https://docs.example.com/a'), 'work');
  assert.equal(rules.assignedContainer(list, 'https://pay.example.com/'), 'bank');
  assert.equal(rules.assignedContainer(list, 'https://notexample.com/'), null);
  assert.equal(rules.assignedContainer(list, 'https://example.com.evil.test/'), null);
  assert.equal(rules.assignedContainer(list, 'gemini://example.com/'), null);
});

test('the proxy fields and the saved setting turn into each other, and a half-filled proxy is never "no proxy"', () => {
  assert.deepEqual(rules.parseProxy('socks5://127.0.0.1:9050'), { type: 'socks5', host: '127.0.0.1', port: '9050' });
  assert.deepEqual(rules.parseProxy('http=a:1;https=b:2'), { type: 'other', rules: 'http=a:1;https=b:2' });
  assert.deepEqual(rules.parseProxy(''), { type: 'none' });
  assert.equal(rules.buildProxy({ type: 'socks5', host: ' 127.0.0.1 ', port: '9050' }), 'socks5://127.0.0.1:9050');
  assert.equal(rules.buildProxy({ type: 'none', host: 'x', port: '1' }), '');
  for (const bad of [{ type: 'socks5', host: '', port: '9050' }, { type: 'http', host: 'a', port: '' }, { type: 'http', host: 'a', port: '70000' }, { type: 'http', host: 'a;b', port: '1' }]) {
    assert.equal(rules.buildProxy(bad), null, JSON.stringify(bad));
  }
});

test('a site is kept for one container only, and what is saved is cleaned', () => {
  const containers = manager();
  containers.saveContainer({ id: 'work', name: 'Work', icon: '💼', color: '#3b82f6', proxy: '', sites: ['mail.example'] });
  const mine = containers.saveContainer({ name: '  Mail  ', icon: '', color: 'red; x:y', proxy: '', sites: ['https://www.mail.example/'] });
  assert.equal(mine.name, 'Mail');
  assert.equal(mine.color, '#7c3aed');
  assert.deepEqual(mine.sites, ['mail.example']);
  assert.deepEqual(containers.getAll().find(c => c.id === 'work').sites, []);
});

test('only a tab in another ordinary container is moved; private and Claude tabs never are', () => {
  const containers = manager();
  containers.saveContainer({ id: 'work', name: 'Work', icon: '💼', color: '#3b82f6', proxy: '', sites: ['intranet.example'] });
  const inDefault = electron.session.fromPartition('persist:recon_default');
  const inWork = electron.session.fromPartition('persist:recon_container_work');
  assert.equal(containers.assignedElsewhere(inDefault, 'https://intranet.example/'), 'work');
  assert.equal(containers.assignedElsewhere(inWork, 'https://intranet.example/'), null);
  assert.equal(containers.assignedElsewhere(inDefault, 'https://other.example/'), null);
  assert.equal(containers.assignedElsewhere(electron.session.fromPartition('recon_ephemeral_1'), 'https://intranet.example/'), null);
  assert.equal(containers.assignedElsewhere(electron.session.fromPartition('persist:recon_claude'), 'https://intranet.example/'), null);
});

test('testing a proxy loads one page through it, and says which way it failed', async () => {
  const containers = manager();
  fetchFails = false;
  assert.deepEqual(await containers.testProxy('socks5://127.0.0.1:9'), { ok: true });
  assert.deepEqual(electron.session.fromPartition('recon_proxy_test').fetched.at(-1), ['https://duckduckgo.com/', 'HEAD']);
  fetchFails = true;
  assert.deepEqual(await containers.testProxy('socks5://127.0.0.1:9'), { ok: false, reason: 'connect' });
  assert.deepEqual(await containers.testProxy('bad-rules'), { ok: false, reason: 'setting' });
  assert.deepEqual(await containers.testProxy(''), { ok: false, reason: 'setting' });
});

test('clearing a container clears storage, cache and remembered sign-in boxes', async () => {
  await manager().clearContainerData('work');
  assert.deepEqual(electron.session.fromPartition('persist:recon_container_work').cleared.slice(-3), ['storage', 'cache', 'auth']);
});

test('the two faults: clearing site data asks for a list that exists, and a proxied container cannot use WebRTC around it', () => {
  const main = read('src/main/index.js');
  assert.doesNotMatch(main, /getContainers\(/);
  assert.equal(typeof ContainerManager.prototype.getContainers, 'undefined');
  assert.match(main, /async function clearSiteData[\s\S]{0,250}containerManager\.getAll\(\)\.map\(/);
  assert.match(main, /containerManager\.hasProxy\(contents\.session\)\) contents\.setWebRTCIPHandlingPolicy\('disable_non_proxied_udp'\)/);
  assert.match(main, /contents\.on\('will-navigate'[\s\S]{0,120}containerManager\.assignedElsewhere\(contents\.session, url\)/);
});

test('every channel the page uses is allowed, and nothing typed becomes markup', () => {
  const page = read('src/renderer/containers-page.js');
  const bridge = read('src/preload/ui.js');
  const used = [...page.matchAll(/invoke\('([^']+)'/g)].map(m => m[1]);
  assert.ok(used.length >= 4);
  for (const channel of used) assert.ok(bridge.includes(`'${channel}'`), channel);
  assert.doesNotMatch(page, /innerHTML|insertAdjacentHTML/);
});

test('the page’s words are plain, and say what is shared', () => {
  const html = read('src/renderer/index.html');
  const panel = html.slice(html.indexOf('id="panel-containers"'), html.indexOf('id="panel-gateway"'));
  assert.doesNotMatch(panel, /cryptographic|zero cross|darknet|incinerat|\bjars?\b|\bpersona\b|volatile/i);
  for (const words of ['History, bookmarks, saved passwords and downloads are shared', 'Tor is not part of this browser', 'DNS lookups go through it', 'Add Personal, Work, Shopping and Banking']) {
    assert.ok(panel.includes(words), words);
  }
});
