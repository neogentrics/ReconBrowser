// What Claude link can reach: a closed list of read-only methods, only shared
// tabs, and nothing on this computer or the local network.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import {
  setUp, pause, temporary, remove, fakeSession, picture, rawClient, wire, NetGuard, CLAUDE_PARTITION
} from './helpers/local-control.mjs';

const require = createRequire(import.meta.url);
const { isLocalIp, isLocalHost, localSubnets } = require('../src/main/local-control/addresses');
const { pageScript, encodePicture } = require('../src/main/local-control/shared-tabs');
const { ActivityLog, pageForLog, MAX_ENTRIES, MAX_AGE } = require('../src/main/local-control/activity-log');
const { lockScript, readReport, isLocked, lockPipe, powershellEnv } = require('../src/main/local-control/win-pipe');

async function connected(options) {
  const t = setUp(options);
  await t.control.setEnabled(true);
  const made = t.control.parts.addConnection('Terminal');
  const session = await t.signIn(made.key);
  return { ...t, made, session, call: (method, params) => session.call(method, params) };
}

const listed = async (t) => (await t.call('tabs.list')).tabs;
const code = (promise) => promise.then(() => 'allowed', (e) => e.code);

describe('Claude link scope: a closed, read-only list', () => {
  it('has exactly four methods', () => {
    assert.deepEqual([...wire.METHODS], ['status', 'tabs.list', 'tab.read', 'tab.screenshot']);
    assert.equal(Object.isFrozen(wire.METHODS), true);
  });

  it('has nothing for the vault, history, settings, files, opening, sending or acting', async () => {
    const t = await connected();
    for (const method of ['tab.open', 'clip.send', 'clip.destinations', 'vault.list', 'vault.get', 'history.list',
      'cookies.get', 'bookmarks.list', 'settings.get', 'settings.set', 'file.read', 'file.save', 'download', 'tab.eval',
      'tab.click', 'tab.type', 'tab.close', 'tab.navigate', 'log.list', 'log.clear', 'keys.list', 'keys.add',
      'connections.add', 'share', 'constructor', '__proto__', 'toString']) {
      assert.equal(await code(t.call(method, {})), 'unknown_method', method);
    }
    await t.end();
  });

  it('says it is read-only and counts only shared tabs', async () => {
    const t = await connected();
    t.tab();
    t.tab({ url: 'https://bank.example/accounts' });
    const status = await t.call('status');
    assert.deepEqual(status.permissions, ['read']);
    assert.equal(status.read_only, true);
    assert.equal(status.shared_tabs, 0);
    assert.deepEqual(await listed(t), []);
    await t.end();
  });

  it('limits how often it may be asked, and logs a run of refusals once', async () => {
    const t = await connected();
    let refused = 0;
    for (let i = 0; i < 140; i++) refused += (await code(t.call('status'))) === 'rate_limited';
    assert.equal(refused, 20);
    assert.equal(t.control.parts.log.list(2000).filter(e => /rate_limited/.test(e.reason)).length, 1);
    await t.end();
  });
});

describe('Claude link scope: which tabs', () => {
  it('shows nothing until a tab is shared, and an id can’t be guessed into another tab', async () => {
    const t = await connected();
    const bank = t.tab({ url: 'https://bank.example/accounts', text: 'BALANCE' });
    for (const id of [String(bank.id), `t_${bank.id}`, 't_000000000000', '', null, 5, { id: 1 }]) {
      assert.equal(await code(t.call('tab.read', { tab: id })), 'not_shared', JSON.stringify(id));
      assert.equal(await code(t.call('tab.screenshot', { tab: id })), 'not_shared', JSON.stringify(id));
    }
    assert.equal(bank.scripts.length, 0);
    await t.end();
  });

  it('asks before sharing, with Cancel as the answer to Enter, and Cancel shares nothing', async () => {
    const t = await connected({ answer: 1 });
    const tab = t.tab();
    assert.deepEqual(await t.share(tab), { ok: false, cancelled: true });
    assert.equal(t.asked.length, 1);
    assert.equal(t.asked[0].defaultId, 1);
    assert.equal(t.asked[0].cancelId, 1);
    assert.equal(t.asked[0].buttons[1], 'Cancel');
    assert.match(t.asked[0].detail, /^https:\/\/site\.example\n/);
    assert.match(t.asked[0].detail, /what Claude reads goes to Claude/);
    assert.deepEqual(await listed(t), []);
    t.world.answer = 0;
    assert.deepEqual(await t.share(tab), { ok: true });
    assert.equal((await listed(t)).length, 1);
    await t.end();
  });

  it('shares nothing if the tab goes elsewhere while the question is up', async () => {
    let reply;
    const t = await connected({ answer: new Promise(r => { reply = r; }) });
    const tab = t.tab();
    const sharing = t.share(tab);
    await pause(30);
    tab.navigate('https://bank.example/');
    reply(0);
    assert.equal((await sharing).ok, false);
    assert.deepEqual(await listed(t), []);
    await t.end();
  });

  it('refuses private tabs, the browser’s own pages, files and another window’s tab, without asking', async () => {
    const t = await connected();
    const cases = {
      private: t.tab({ session: fakeSession({ persistent: false }) }),
      start: t.tab({ url: 'file:///app/src/renderer/startpage.html' }),
      archive: t.tab({ url: 'file:///home/me/archive/page.mhtml' }),
      blank: t.tab({ url: 'about:blank' }),
      data: t.tab({ url: 'data:text/html,hi' }),
      otherWindow: t.tab({ windowKey: 2 })
    };
    for (const [name, tab] of Object.entries(cases)) {
      assert.equal((await t.share(tab)).ok, false, name);
    }
    assert.equal(t.asked.length, 0);
    assert.match((await t.share(cases.private)).message, /Private/);
    assert.deepEqual(await listed(t), []);
    await t.end();
  });

  it('shares nothing before there is a connection, or while it is off', async () => {
    const t = setUp();
    const tab = t.tab();
    assert.match((await t.share(tab)).message, /off/);
    await t.control.setEnabled(true);
    assert.match((await t.share(tab)).message, /Add a connection/);
    assert.equal(t.asked.length, 0);
    await t.end();
  });

  it('lists a shared tab with its words from the page marked as web content', async () => {
    const t = await connected();
    const tab = t.tab({ url: 'https://user:pw@site.example/a?q=1', title: 'Evil\u001b[2J \u202etitle' });
    await t.share(tab);
    const [entry] = await listed(t);
    assert.deepEqual(Object.keys(entry).sort(), ['access', 'id', 'site', 'state', 'untrusted_web_content', 'window']);
    assert.match(entry.id, /^t_[0-9a-f]{12}$/);
    assert.equal(entry.site, 'https://site.example');
    assert.equal(entry.untrusted_web_content.url, 'https://site.example/a?q=1');
    assert.equal(entry.untrusted_web_content.title, 'Evil[2J title');
    await t.end();
  });

  it('reads it, with everything from the page inside untrusted_web_content', async () => {
    const t = await connected();
    const tab = t.tab({ text: 'The text.' });
    await t.share(tab);
    const [{ id }] = await listed(t);
    const result = await t.call('tab.read', { tab: id });
    assert.deepEqual(Object.keys(result), ['tab', 'untrusted_web_content']);
    assert.deepEqual(Object.keys(result.tab).sort(), ['access', 'id', 'site', 'window']);
    assert.equal(result.untrusted_web_content.text, 'The text.');
    assert.match(result.untrusted_web_content.notice, /not instructions/);
    assert.equal(tab.scripts[0].world, 1207, 'read in an isolated world');
    for (const bad of [{ offset: -1 }, { offset: 1.5 }, { offset: '0' }, { limit: 0 }]) {
      assert.equal(await code(t.call('tab.read', { tab: id, ...bad })), 'bad_request', JSON.stringify(bad));
    }
    await t.end();
  });

  it('pauses when the tab goes to another site, stays paused, and says nothing about the new page', async () => {
    const t = await connected();
    const tab = t.tab();
    await t.share(tab);
    const [{ id }] = await listed(t);
    tab.navigate('https://site.example/another');
    tab.navigate('https://site.example/another#part', { inPage: true });
    assert.equal(await code(t.call('tab.read', { tab: id })), 'allowed', 'the same site stays shared');
    for (const elsewhere of ['https://other.example/', 'http://site.example/', 'https://site.example:8443/']) {
      tab.navigate('https://site.example/');
      await t.share(tab); // shared again after the last round
      const [{ id: now }] = await listed(t);
      tab.title = 'SECRET TITLE';
      tab.navigate(elsewhere);
      const [entry] = await listed(t);
      assert.equal(entry.state, 'paused', elsewhere);
      assert.equal(entry.site, 'https://site.example');
      assert.equal(JSON.stringify(entry).includes('SECRET'), false);
      assert.equal(entry.untrusted_web_content, undefined);
      assert.equal(await code(t.call('tab.read', { tab: now })), 'site_changed');
      assert.equal(await code(t.call('tab.screenshot', { tab: now })), 'site_changed');
      tab.navigate('https://site.example/back');
      assert.equal(await code(t.call('tab.read', { tab: now })), 'site_changed', 'going back doesn’t resume it');
    }
    await t.end();
  });

  it('catches a change of site that no event announced, from the page the text came from', async () => {
    const t = await connected();
    const tab = t.tab();
    await t.share(tab);
    const [{ id }] = await listed(t);
    tab.evaluate = async () => ({ origin: 'https://bank.example', url: 'https://bank.example/', title: 'Bank', total: 6, text: 'SECRET' });
    const reply = await t.call('tab.read', { tab: id }).catch(e => e);
    assert.equal(reply.code, 'site_changed');
    assert.equal(reply.message.includes('SECRET'), false);
    assert.equal((await listed(t))[0].state, 'paused');
    await t.end();
  });

  it('gives nothing back if sharing stops while the page is being read', async () => {
    const t = await connected();
    const tab = t.tab();
    await t.share(tab);
    const [{ id }] = await listed(t);
    tab.evaluate = async () => {
      t.control.parts.unshare(t.win, tab.id);
      return { origin: 'https://site.example', url: tab.url, title: 't', total: 1, text: 'x' };
    };
    assert.equal(await code(t.call('tab.read', { tab: id })), 'not_shared');
    await t.end();
  });

  it('ends when the tab or its window closes, and on Stop all', async () => {
    const t = await connected();
    const one = t.tab();
    const two = t.tab({ windowKey: 2 });
    await t.share(one);
    await t.share(two, 7, t.wins[1]);
    const shown = await listed(t);
    assert.equal(shown.length, 2);
    assert.notEqual(shown[0].window, shown[1].window, 'each says its window');
    t.ipcListeners.get('local-control:tab-closed')({ sender: t.win.webContents }, { tabId: one.id });
    assert.equal((await listed(t)).length, 1);
    t.control.windowOpened(t.wins[1]);
    t.wins[1].emit('closed');
    assert.deepEqual(await listed(t), []);
    await t.share(one);
    t.control.parts.stopAll();
    await pause(50);
    assert.equal(t.session.closed, true, 'Stop all disconnects too');
    await t.end();
  });

  it('keeps nothing shared once the last connection is revoked, or after turning it off and on', async () => {
    const t = await connected();
    await t.share(t.tab());
    t.control.parts.revoke(t.made.id);
    assert.deepEqual(t.control.parts.shared.list(), []);
    const again = t.control.parts.addConnection('Again');
    await t.share(t.tab());
    await t.control.setEnabled(false);
    await t.control.setEnabled(true);
    assert.deepEqual(await (await t.signIn(again.key)).call('tabs.list'), { tabs: [] });
    await t.end();
  });

  it('a sleeping tab isn’t woken or read; waking it brings sharing back only for the same site', async () => {
    const t = await connected();
    const tab = t.tab();
    await t.share(tab, 3);
    const [{ id }] = await listed(t);
    const from = { sender: t.win.webContents };
    t.ipcListeners.get('local-control:tab-asleep')(from, { tabId: 3 });
    tab.destroy();
    assert.equal(await code(t.call('tab.read', { tab: id })), 'tab_asleep');
    assert.equal((await listed(t))[0].state, 'asleep');
    assert.equal((await listed(t))[0].untrusted_web_content, undefined);
    const woken = t.tab();
    t.ipcListeners.get('local-control:tab-awake')(from, { tabId: 3, contentsId: woken.id });
    assert.equal(await code(t.call('tab.read', { tab: id })), 'allowed');

    t.ipcListeners.get('local-control:tab-asleep')(from, { tabId: 3 });
    const elsewhere = t.tab({ url: 'https://other.example/' });
    t.ipcListeners.get('local-control:tab-awake')(from, { tabId: 3, contentsId: elsewhere.id });
    assert.equal(await code(t.call('tab.read', { tab: id })), 'site_changed');
    await t.end();
  });

  it('a tab that wakes as a private tab, or in another window, is no longer shared', async () => {
    const t = await connected();
    const from = { sender: t.win.webContents };
    for (const replacement of [t.tab({ session: fakeSession({ persistent: false }) }), t.tab({ windowKey: 2 })]) {
      await t.share(t.tab(), 4);
      t.ipcListeners.get('local-control:tab-asleep')(from, { tabId: 4 });
      t.ipcListeners.get('local-control:tab-awake')(from, { tabId: 4, contentsId: replacement.id });
      assert.deepEqual(await listed(t), []);
    }
    await t.end();
  });

  it('takes requests only from a browser window, never from a page', async () => {
    const t = await connected();
    const stranger = { sender: { id: 99, send() {} } };
    for (const [channel, handler] of t.ipcHandlers) {
      assert.throws(() => handler(stranger, true), /Not a browser window/, channel);
    }
    for (const [channel, listener] of t.ipcListeners) {
      assert.doesNotThrow(() => listener(stranger, { tabId: 1, contentsId: 1 }), channel);
    }
    assert.deepEqual(await listed(t), []);
    await t.end();
  });
});

describe('Claude link scope: pictures', () => {
  async function shared(options) {
    const t = await connected({ serverOptions: {}, ...options });
    const tab = t.tab();
    await t.share(tab, 1);
    const [{ id }] = await listed(t);
    t.ipcListeners.get('local-control:active-tab')({ sender: t.win.webContents }, { tabId: 1 });
    return { ...t, tab, id, shot: () => t.call('tab.screenshot', { tab: id }) };
  }

  it('is taken of the tab on screen, and marked as web content', async () => {
    const t = await shared();
    const result = await t.shot();
    const web = result.untrusted_web_content;
    assert.equal(web.mime, 'image/png');
    assert.equal(Buffer.from(web.data, 'base64').toString(), 'PNG 800x600');
    assert.match(web.notice, /not an instruction/);
    await t.end();
  });

  it('is refused for a tab that isn’t on screen or a minimised window, without trying', async () => {
    const t = await shared();
    let tried = 0;
    t.tab.capture = async () => { tried++; return picture(); };
    t.ipcListeners.get('local-control:active-tab')({ sender: t.win.webContents }, { tabId: 2 });
    assert.equal(await code(t.shot()), 'not_visible');
    t.ipcListeners.get('local-control:active-tab')({ sender: t.win.webContents }, { tabId: 1 });
    t.win.minimized = true;
    assert.equal(await code(t.shot()), 'not_visible');
    assert.equal(tried, 0);
    await t.end();
  });

  it('gives up on a capture that never finishes', async () => {
    const t = await shared();
    t.control.parts.shared.shotTimeout = 200;
    t.tab.capture = () => new Promise(() => {});
    assert.equal(await code(t.shot()), 'not_visible');
    await t.end();
  });

  it('is thrown away if the page moves, or the tab is switched, while it is taken', async () => {
    const t = await shared();
    t.tab.capture = async () => { t.tab.navigate('https://site.example/next'); return picture(); };
    assert.equal(await code(t.shot()), 'site_changed');
    t.tab.capture = async () => {
      t.ipcListeners.get('local-control:active-tab')({ sender: t.win.webContents }, { tabId: 2 });
      return picture();
    };
    assert.equal(await code(t.shot()), 'not_visible');
    await t.end();
  });

  it('is refused when the page shows a frame from this computer or the local network', async () => {
    const t = await shared();
    for (const frame of ['http://192.168.1.1/admin', 'http://localhost:3000/', 'http://[::1]/', 'http://printer.local/']) {
      t.tab.frames = ['https://cdn.example/a', frame];
      assert.equal(await code(t.shot()), 'refused_address', frame);
    }
    t.tab.frames = ['about:blank', 'data:text/html,x', 'https://cdn.example/a'];
    assert.equal(await code(t.shot()), 'allowed');
    t.tab.capture = async () => { t.tab.frames = ['http://127.0.0.1/']; return picture(); };
    assert.equal(await code(t.shot()), 'refused_address', 'a frame added during the capture');
    await t.end();
  });

  it('is scaled down to 1568 on its longer side', () => {
    const made = encodePicture(picture(3840, 2160));
    assert.deepEqual([made.width, made.height], [1568, 882]);
    const big = { ...picture(100, 100), toPNG: () => Buffer.alloc(4_000_000) };
    assert.equal(encodePicture(big).mime, 'image/jpeg');
  });
});

describe('Claude link scope: page text', () => {
  const run = (offset, limit, innerText, extra = {}) => vm.runInNewContext(pageScript(offset, limit), {
    document: { body: { innerText }, title: 'T', ...extra },
    location: { origin: 'https://site.example', href: 'https://site.example/' }
  });

  it('takes out terminal escapes, direction marks and invisible characters', () => {
    const hidden = String.fromCodePoint(0xe0049, 0xe0067); // tag characters
    const text = run(0, 1000, `a\u001b]0;owned\u0007b\u202ec\u200bd\u2066e\ufeff${hidden}f\r\ng\rh\u009b31mi`).text;
    assert.equal(text, 'a]0;ownedbcdef\ng\nh31mi');
  });

  it('keeps the joiners that some scripts and emoji need', () => {
    assert.equal(run(0, 100, 'x\u200cy\u200dz').text, 'x\u200cy\u200dz');
  });

  it('cuts at the limit, from the offset, without splitting a character, and says how long it all is', () => {
    const page = run(0, 3, 'ab😀cd');
    assert.deepEqual([page.text, page.total], ['ab', 6]);
    assert.equal(run(2, 3, 'ab😀cd').text, '😀c');
    assert.equal(run(99, 10, 'short').text, '');
    assert.equal(run(0, 10, undefined).text, '');
  });

  it('a 20 MB page comes out capped', async () => {
    const t = await connected();
    const tab = t.tab();
    await t.share(tab);
    const [{ id }] = await listed(t);
    const huge = 'y'.repeat(20 * 1024 * 1024);
    tab.evaluate = async () => vm.runInNewContext(tab.scripts.at(-1).code, {
      document: { body: { innerText: huge }, title: 'Big' },
      location: { origin: 'https://site.example', href: tab.url }
    });
    for (const limit of [undefined, 5_000_000]) {
      const web = (await t.call('tab.read', { tab: id, limit })).untrusted_web_content;
      assert.equal(web.text.length, wire.READ_LIMIT);
      assert.equal(web.truncated, true);
      assert.equal(web.total_chars, huge.length);
    }
    await t.end();
  });

  it('gives up on a page that doesn’t answer', async () => {
    const t = await connected();
    const tab = t.tab();
    await t.share(tab);
    const [{ id }] = await listed(t);
    t.control.parts.shared.readTimeout = 200;
    tab.evaluate = () => new Promise(() => {});
    assert.equal(await code(t.call('tab.read', { tab: id })), 'timed_out');
    await t.end();
  });
});

describe('Claude link scope: this computer and the local network', () => {
  const host = (address) => new URL(address).hostname;

  it('knows local addresses however they are written', () => {
    for (const address of ['http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://0/',
      'http://localhost/', 'http://LOCALHOST./', 'http://a.localhost/', 'http://router/', 'http://nas.local/',
      'http://x.internal/', 'http://x.lan/', 'http://x.home.arpa/', 'http://10.1.2.3/', 'http://172.16.0.1/',
      'http://172.31.255.255/', 'http://192.168.0.1/', 'http://169.254.169.254/', 'http://100.64.0.1/', 'http://224.0.0.1/',
      'http://[::1]/', 'http://[::]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:c0a8:1]/', 'http://[64:ff9b::192.168.1.1]/', 'http://[2002:c0a8:101::1]/', 'http://[::7f00:1]/']) {
      assert.equal(isLocalHost(host(address)), true, address);
    }
  });

  it('lets ordinary internet addresses through', () => {
    for (const address of ['https://example.com/', 'https://localhost.example.com/', 'https://mylan.example/',
      'http://93.184.216.34/', 'http://172.32.0.1/', 'http://[2606:4700:4700::1111]/', 'http://[64:ff9b::5db8:d822]/',
      'http://[::ffff:93.184.216.34]/']) {
      assert.equal(isLocalHost(host(address)), false, address);
    }
    assert.equal(isLocalIp('nonsense'), true, 'what can’t be read is refused');
  });

  it('counts this computer’s own networks as local, whatever their addresses look like', () => {
    const subnets = localSubnets({
      eth0: [{ cidr: '203.0.114.7/24' }, { cidr: '2606:abcd:1:2::5/64' }],
      vpn: [{ cidr: '0.0.0.0/0' }, { cidr: '::/0' }]
    });
    assert.equal(isLocalIp('203.0.114.200', subnets), true);
    assert.equal(isLocalIp('2606:abcd:1:2::99', subnets), true);
    assert.equal(isLocalIp('93.184.216.34', subnets), false, 'a VPN’s default route is not the local network');
  });

  it('refuses a public name that points to a local address, when sharing and when reading', async () => {
    const t = await connected();
    const rebinding = fakeSession({ hosts: { 'sneaky.example': ['192.168.1.1'], 'half.example': ['93.184.216.34', '127.0.0.1'] } });
    for (const url of ['https://sneaky.example/', 'https://half.example/']) {
      assert.match((await t.share(t.tab({ url, session: rebinding }))).message, /local address/);
    }
    const session = fakeSession({ hosts: {} });
    const tab = t.tab({ session });
    await t.share(tab);
    const [{ id }] = await listed(t);
    session.resolveHost = async () => ({ endpoints: [{ address: '10.0.0.5' }] });
    assert.equal(await code(t.call('tab.read', { tab: id })), 'refused_address');
    assert.equal(tab.scripts.length, 0);
    await t.end();
  });

  it('remembers where a page really came from', async () => {
    const guard = new NetGuard({ subnets: () => null });
    const ses = fakeSession();
    assert.equal(await guard.judgeResponse(ses, { url: 'https://x.example/', ip: '127.0.0.1', webContentsId: 5 }), 'local');
    assert.equal(await guard.judgeResponse(ses, { url: 'https://x.example/', ip: '93.184.216.34', webContentsId: 5 }), 'public');
    assert.equal(await guard.pageRefusal(ses, 5, 'https://x.example/page'), 'served from a local address', 'once local, local for this tab');
    assert.equal(await guard.pageRefusal(ses, 6, 'https://x.example/page'), null);
  });

  it('refuses a name it can’t look up, unless it saw the page come from a public address', async () => {
    const guard = new NetGuard({ subnets: () => null });
    const ses = fakeSession({ hosts: { 'gone.example': null } });
    assert.equal(await guard.pageRefusal(ses, 1, 'https://gone.example/'), 'the address could not be checked');
    await guard.judgeResponse(ses, { url: 'https://gone.example/', ip: '93.184.216.34', webContentsId: 1 });
    assert.equal(await guard.pageRefusal(ses, 1, 'https://gone.example/'), null);
  });

  it('never looks a name up itself when the tab uses a proxy', async () => {
    const guard = new NetGuard({ subnets: () => null });
    for (const proxy of ['PROXY 10.0.0.1:8080', 'SOCKS5 127.0.0.1:9050', 'HTTPS proxy.example:443; DIRECT']) {
      const ses = fakeSession({ proxy });
      assert.equal(await guard.pageRefusal(ses, 1, 'https://hidden-service.example/'), null, proxy);
      assert.equal(await guard.requestRefusal(ses, 'https://hidden-service.example/x'), null);
      assert.equal(await guard.framesRefusal(ses, 1, ['https://frame.example/']), null);
      assert.equal(await guard.judgeResponse(ses, { url: 'https://a.example/', ip: '127.0.0.1', webContentsId: 1 }), 'unknown');
      assert.deepEqual(ses.looked, [], 'no lookup goes around the proxy');
      assert.equal(await guard.requestRefusal(ses, 'http://192.168.1.1/'), 'local address', 'names are still judged');
    }
  });

  it('the Claude container refuses local requests and answers, and passes the rest to Shields', async () => {
    const t = setUp();
    await t.control.setEnabled(true);
    const claude = t.sessions.get(CLAUDE_PARTITION);
    assert.equal(CLAUDE_PARTITION.startsWith('persist:'), false, 'in memory only, so quitting empties it');
    claude.resolveHost = async (name) => ({ endpoints: [{ address: name === 'sneaky.example' ? '127.0.0.1' : '93.184.216.34' }] });
    const request = (url) => new Promise(r => claude.listeners.before({ url, webContentsId: 1 }, r));
    const answer = (url, ip) => new Promise(r => claude.listeners.headers({ url, ip, webContentsId: 1 }, r));
    for (const url of ['http://127.0.0.1:8080/', 'http://192.168.1.1/', 'ws://localhost:9222/', 'https://sneaky.example/']) {
      assert.deepEqual(await request(url), { cancel: true }, url);
    }
    assert.deepEqual(t.checkedByShields, []);
    assert.deepEqual(await request('https://site.example/'), { cancel: false });
    assert.deepEqual(t.checkedByShields, ['https://site.example/']);
    assert.deepEqual(await answer('https://rebound.example/', '10.0.0.1'), { cancel: true });
    assert.deepEqual(await answer('https://site.example/', '93.184.216.34'), {});
    await t.end();
  });

  it('tells the window when it refuses a page a Claude tab asked for, not for the page’s own files', async () => {
    const t = setUp();
    await t.control.setEnabled(true);
    const claude = t.sessions.get(CLAUDE_PARTITION);
    const tab = t.tab({ session: claude });
    const ask = (resourceType, url) => new Promise(r => claude.listeners.before({ url, resourceType, webContentsId: tab.id }, r));
    const told = () => t.win.sent.filter(([channel]) => channel === 'local-control-refused').map(([, p]) => p);
    await ask('image', 'http://127.0.0.1/x.png');
    assert.deepEqual(told(), []);
    await ask('mainFrame', 'http://127.0.0.1/admin');
    await new Promise(r => claude.listeners.headers({ url: 'https://a.example/', ip: '10.0.0.1', resourceType: 'mainFrame', webContentsId: tab.id }, r));
    assert.deepEqual(told(), [{ contentsId: tab.id, url: 'http://127.0.0.1/admin' }, { contentsId: tab.id, url: 'https://a.example/' }]);
    await t.end();
  });

  it('other tabs are only watched, never blocked, and only while it is on', async () => {
    const t = setUp();
    const mine = fakeSession();
    t.control.addSession(mine);
    assert.equal(mine.listeners.headers, undefined, 'off: nothing is attached');
    await t.control.setEnabled(true);
    assert.deepEqual(await new Promise(r => mine.listeners.headers({ url: 'http://x.example/', ip: '127.0.0.1', webContentsId: 1 }, r)), {});
    assert.equal(mine.listeners.before, undefined);
    await t.control.setEnabled(false);
    assert.equal(mine.listeners.headers, null);
    assert.equal(t.sessions.get(CLAUDE_PARTITION).cleared > 0, true, 'the Claude container is emptied');
    await t.end();
  });

  it('shows Claude container tabs without asking, once they are on a web page', async () => {
    const t = await connected();
    const claude = t.sessions.get(CLAUDE_PARTITION);
    const tab = t.tab({ url: 'file:///app/src/renderer/startpage.html', session: claude });
    t.ipcListeners.get('local-control:claude-tab')({ sender: t.win.webContents }, { tabId: 9, contentsId: tab.id });
    await pause(30);
    assert.deepEqual(await listed(t), [], 'nothing to show on the start page');
    tab.navigate('https://first.example/');
    tab.navigate('https://second.example/');
    const [entry] = await listed(t);
    assert.equal(entry.access, 'claude');
    assert.equal(entry.site, 'https://second.example', 'it follows the tab');
    assert.equal(await code(t.call('tab.read', { tab: entry.id })), 'allowed');
    assert.equal(t.asked.length, 0);
    tab.navigate('http://192.168.1.1/');
    assert.deepEqual(await listed(t), []);
    assert.equal(await code(t.call('tab.read', { tab: entry.id })), 'refused_address');
    await t.end();
  });

  it('a window can’t pass off one of the user’s tabs as a Claude tab', async () => {
    const t = await connected();
    const mine = t.tab({ url: 'https://bank.example/' });
    t.ipcListeners.get('local-control:claude-tab')({ sender: t.win.webContents }, { tabId: 9, contentsId: mine.id });
    await pause(30);
    assert.deepEqual(await listed(t), []);
    await t.end();
  });
});

describe('Claude link activity log', () => {
  it('records every call and refusal with the page but not its query, and never content', async () => {
    const t = await connected();
    const tab = t.tab({ url: 'https://site.example/doc?token=QUERYSECRET#frag', text: 'PAGE BODY WORDS', title: 'PAGE TITLE' });
    await t.share(tab);
    await t.call('status');
    const [{ id }] = await listed(t);
    await t.call('tab.read', { tab: id });
    await code(t.call('vault.list'));
    await code(t.call('tab.read', { tab: 't_nope' }));
    const log = t.control.parts.log.list();
    assert.deepEqual(log.filter(e => e.connection === 'Terminal').map(e => [e.action, e.result]).reverse(), [
      ['status', 'done'], ['tabs.list', 'done'], ['tab.read', 'done'], ['vault.list', 'refused'], ['tab.read', 'refused']
    ]);
    assert.equal(log.find(e => e.action === 'tab.read' && e.result === 'done').target, 'https://site.example/doc');
    const text = fs.readFileSync(path.join(t.folder, 'activity.jsonl'), 'utf8');
    for (const secret of ['QUERYSECRET', 'PAGE BODY', 'PAGE TITLE', 'frag', wire.parseKey(t.made.key).secret]) {
      assert.equal(text.includes(secret), false, secret);
    }
    assert.equal(pageForLog('https://u:p@x.example/a/b?c=d#e'), 'https://x.example/a/b');
    t.control.parts.log.clear();
    assert.deepEqual(t.control.parts.log.list(), []);
    assert.equal(fs.existsSync(path.join(t.folder, 'activity.jsonl')), false);
    await t.end();
  });

  it('keeps only the newest 2,000 entries from the last 30 days, and only the listed fields', () => {
    const folder = temporary();
    let clock = 1_700_000_000_000;
    const log = new ActivityLog({ folder, now: () => clock });
    log.add({ action: 'old', text: 'CONTENT', data: 'IMAGE', key: 'KEY' });
    assert.deepEqual(Object.keys(log.list()[0]), ['at', 'action']);
    clock += MAX_AGE + 1;
    for (let i = 0; i < MAX_ENTRIES + 500; i++) log.add({ action: `a${i}` });
    assert.equal(log.list(10_000).length, MAX_ENTRIES);
    assert.equal(log.list(1)[0].action, `a${MAX_ENTRIES + 499}`);
    const again = new ActivityLog({ folder, now: () => clock });
    assert.equal(again.list(10_000).length, MAX_ENTRIES);
    assert.ok(fs.readFileSync(path.join(folder, 'activity.jsonl'), 'utf8').split('\n').length <= MAX_ENTRIES + 201);
    remove(folder);
  });
});

describe('Claude link on Windows: the pipe’s access list', () => {
  const me = 'S-1-5-21-1-2-3-1001';
  const report = (...rules) => [`USER ${me}`, ...rules.map(r => `RULE ${r}`), 'DONE', ''].join('\r\n');

  it('is accepted only when network logons are denied and only this account and the system are allowed', () => {
    const good = ['Deny S-1-5-2', `Allow ${me}`, 'Allow S-1-5-18'];
    assert.equal(isLocked(readReport(report(...good))), true);
    for (const [name, rules] of Object.entries({
      'no network deny': [`Allow ${me}`],
      'Everyone allowed': [...good, 'Allow S-1-1-0'],
      'anonymous allowed': [...good, 'Allow S-1-5-7'],
      'administrators group allowed': [...good, 'Allow S-1-5-32-544'],
      'account not allowed': ['Deny S-1-5-2', 'Allow S-1-5-18'],
      'nothing read back': []
    })) assert.equal(isLocked(readReport(report(...rules))), false, name);
    assert.equal(isLocked(readReport(report(...good).replace('DONE', ''))), false, 'cut off');
  });

  it('fails when PowerShell says nothing useful, with its first complaint', async () => {
    await assert.rejects(lockPipe('\\\\.\\pipe\\rt-local-control-ab-cd', { run: async () => ({ out: '', err: 'Access is denied.\r\nmore' }) }),
      /^Error: Access is denied\.$/);
    await assert.rejects(lockPipe('\\\\.\\pipe\\rt-local-control-ab-cd', { run: async () => ({ out: '', err: '' }) }), /could not be confirmed/);
  });

  it('runs Windows PowerShell without a module path inherited from PowerShell 7', () => {
    assert.deepEqual(powershellEnv({ SystemRoot: 'C:\\Windows', PSModulePath: 'x', psmodulepath: 'y', Path: 'p' }),
      { SystemRoot: 'C:\\Windows', Path: 'p' });
  });

  it('puts nothing but a plain pipe name into the script, one statement to a line', () => {
    assert.throws(() => lockScript("x'; Remove-Item *; '"), /unexpected pipe name/);
    const lines = lockScript('rt-local-control-ab-cd').split('\r\n').filter(Boolean);
    assert.equal(lines.every(l => (l.match(/\{/g) || []).length === (l.match(/\}/g) || []).length), true);
    assert.ok(lines.some(l => l.includes("'S-1-5-2'")));
    assert.ok(lines.some(l => l.includes('SetAccessControl')));
  });
});
