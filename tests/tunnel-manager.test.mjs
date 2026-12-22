// The private tunnel's rules, tested without a real helper: a stand-in speaks the helper's protocol.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TunnelManager, findHelper } = require('../src/main/tunnel/manager.js');
const sealed = require('../src/main/tunnel/sealed.js');

/** A helper that does what the real one does on its pipes, driven by the test. */
function fakeHelper() {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.written = [];
  child.stdin.on('data', d => child.written.push(...String(d).split('\n').filter(Boolean)));
  child.say = (obj) => child.stdout.write(JSON.stringify(obj) + '\n');
  child.killed = false;
  child.kill = () => { child.killed = true; child.emit('exit', 0); };
  return child;
}

function rig({ helperPath = '/fake/recon-tunnel' } = {}) {
  const calls = [];
  const events = [];
  const helper = fakeHelper();
  const spawned = [];
  const manager = new TunnelManager({
    helperPath,
    applyRule: async (rule) => { events.push(`rule:${rule.kind}`); calls.push(rule); },
    spawn: (...args) => { events.push('spawn'); spawned.push(args); return helper; },
    randomBytes: () => Buffer.from('0123456789abcdef0123456789abcdef')
  });
  return { manager, helper, calls, events, spawned };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const CONF = '[Interface]\nPrivateKey = SECRET-KEY-TEXT\n';

async function connected(r) {
  const done = r.manager.connect(CONF);
  await settle();
  r.helper.say({ event: 'ready', port: 4321, coversEverything: true });
  await done;
  r.helper.say({ event: 'state', state: 'connected', handshake: 1700000000 });
  await settle();
  await r.manager.work;
}

describe('the private tunnel', () => {
  it('blocks everything before the helper starts', async () => {
    const r = rig();
    const done = r.manager.connect(CONF);
    await settle();
    assert.deepEqual(r.events.slice(0, 2), ['rule:block', 'spawn']);
    r.helper.say({ event: 'ready', port: 4321 });
    await done;
    assert.equal(r.manager.status().state, 'connecting');
    // Waiting for the server, the browser is still blocked, not on the proxy
    assert.deepEqual(r.calls.map(c => c.kind), ['block']);
  });

  it('gives the key on standard input only, never in a command line or a file name', async () => {
    const r = rig();
    const done = r.manager.connect(CONF);
    await settle();
    r.helper.say({ event: 'ready', port: 4321 });
    await done;
    const [file, args, options] = r.spawned[0];
    assert.equal(file, '/fake/recon-tunnel');
    assert.deepEqual(args, []);
    assert.ok(!JSON.stringify(options).includes('SECRET-KEY-TEXT'));
    const first = JSON.parse(r.helper.written[0]);
    assert.equal(first.config, CONF);
    assert.equal(first.user, 'recon');
    assert.match(first.password, /^[A-Za-z0-9_-]{20,}$/);
    // And the status the page sees never holds it
    assert.ok(!JSON.stringify(r.manager.status()).includes('SECRET-KEY-TEXT'));
  });

  it('puts the proxy on only once the server has answered', async () => {
    const r = rig();
    await connected(r);
    assert.equal(r.manager.status().state, 'connected');
    assert.deepEqual(r.calls.map(c => c.kind), ['block', 'proxy']);
    assert.equal(r.calls[1].rules, 'http://127.0.0.1:4321');
  });

  it('goes back to the block when the server stops answering, and again when it does', async () => {
    const r = rig();
    await connected(r);
    r.helper.say({ event: 'state', state: 'lost', handshake: 1700000000 });
    await settle(); await r.manager.work;
    assert.equal(r.manager.status().state, 'lost');
    assert.equal(r.manager.currentRule().kind, 'block');
    r.helper.say({ event: 'state', state: 'connected', handshake: 1700000100 });
    await settle(); await r.manager.work;
    assert.equal(r.manager.currentRule().kind, 'proxy');
  });

  it('stays blocked, not open, when the helper dies', async () => {
    const r = rig();
    await connected(r);
    r.helper.emit('exit', 1);
    await settle(); await r.manager.work;
    assert.equal(r.manager.status().state, 'error');
    assert.equal(r.manager.currentRule().kind, 'block');
    assert.ok(r.manager.isActive(), 'only Disconnect ends the block');
    assert.ok(!r.calls.some(c => c.kind === 'off'));
  });

  it('stays blocked when the helper reports an error', async () => {
    const r = rig();
    const done = r.manager.connect(CONF);
    await settle();
    r.helper.say({ event: 'error', message: 'the file has no PrivateKey' });
    await done;
    assert.equal(r.manager.status().state, 'error');
    assert.equal(r.manager.status().message, 'the file has no PrivateKey');
    assert.equal(r.manager.currentRule().kind, 'block');
  });

  it('goes back to normal only when the person disconnects', async () => {
    const r = rig();
    await connected(r);
    await r.manager.disconnect();
    assert.equal(r.manager.status().state, 'off');
    assert.equal(r.manager.currentRule().kind, 'off');
    assert.ok(!r.manager.isActive());
    assert.ok(r.helper.written.some(line => line.includes('"stop"')), 'the helper is asked to stop');
  });

  it('answers the proxy login for this run, on this computer, and for nothing else', async () => {
    const r = rig();
    await connected(r);
    const ask = (over) => r.manager.proxyLogin({ isProxy: true, host: '127.0.0.1', port: 4321, ...over });
    assert.equal(ask({}).user, 'recon');
    assert.equal(ask({ isProxy: false }), null, 'a web site asking for a password');
    assert.equal(ask({ host: 'proxy.example.com' }), null);
    assert.equal(ask({ port: 8080 }), null);
    await r.manager.disconnect();
    assert.equal(ask({}), null, 'nothing is answered once it is off');
  });

  it('ignores what an old helper says after a new start', async () => {
    const r = rig();
    await connected(r);
    const old = r.helper;
    await r.manager.disconnect();
    old.say({ event: 'state', state: 'connected', handshake: 1 });
    await settle(); await r.manager.work;
    assert.equal(r.manager.currentRule().kind, 'off');
  });

  it('says so, and does not block, when the helper is not part of this copy', async () => {
    const r = rig({ helperPath: null });
    const status = await r.manager.connect(CONF);
    assert.equal(status.state, 'error');
    assert.match(status.message, /not part of this copy/);
    assert.equal(r.calls.length, 0);
    assert.equal(status.available, false);
  });

  it('refuses an empty configuration without blocking', async () => {
    const r = rig();
    const status = await r.manager.connect('   ');
    assert.equal(status.state, 'error');
    assert.equal(r.calls.length, 0);
  });

  it('shutdown ends the helper', async () => {
    const r = rig();
    await connected(r);
    r.manager.shutdown();
    assert.ok(r.helper.killed);
  });

  it('finds the helper in the packaged resources first, then where it is built', () => {
    const present = new Set(['/app/resources/tunnel/recon-tunnel', '/repo/tunnel-helper/bin/linux-x64/recon-tunnel']);
    const exists = (p) => present.has(p);
    assert.equal(findHelper({ platform: 'linux', arch: 'x64', resourcesPath: '/app/resources', root: '/repo', exists }), '/app/resources/tunnel/recon-tunnel');
    present.delete('/app/resources/tunnel/recon-tunnel');
    assert.equal(findHelper({ platform: 'linux', arch: 'x64', resourcesPath: '/app/resources', root: '/repo', exists }), '/repo/tunnel-helper/bin/linux-x64/recon-tunnel');
    assert.equal(findHelper({ platform: 'win32', arch: 'arm64', resourcesPath: '', root: 'C:/r', exists: () => false }), null);
    assert.equal(findHelper({ platform: 'freebsd', exists }), null);
  });
});

describe('a saved configuration', () => {
  it('opens with the passphrase and with nothing else', () => {
    const file = sealed.seal(CONF, 'correct horse battery');
    assert.equal(sealed.open(file, 'correct horse battery'), CONF);
    assert.throws(() => sealed.open(file, 'wrong passphrase!'), /does not open/);
    assert.throws(() => sealed.open(file, ''), /does not open/);
  });

  it('does not hold the key in the clear, and differs every time', () => {
    const a = sealed.seal(CONF, 'correct horse battery');
    const b = sealed.seal(CONF, 'correct horse battery');
    assert.ok(!a.includes('SECRET-KEY-TEXT'));
    assert.notDeepEqual(a, b, 'a fresh salt and nonce every time');
  });

  it('notices a changed or cut file', () => {
    const file = Buffer.from(sealed.seal(CONF, 'correct horse battery'));
    const changed = Buffer.from(file); changed[changed.length - 1] ^= 1;
    assert.throws(() => sealed.open(changed, 'correct horse battery'), /does not open/);
    assert.throws(() => sealed.open(file.subarray(0, 20), 'correct horse battery'), /does not open/);
    assert.throws(() => sealed.open(Buffer.from('not a saved tunnel at all, just text'), 'correct horse battery'), /does not open/);
  });

  it('wants a passphrase worth the name', () => {
    assert.throws(() => sealed.seal(CONF, 'short'), /at least 8/);
    assert.throws(() => sealed.seal(CONF, ''), /at least 8/);
  });
});
