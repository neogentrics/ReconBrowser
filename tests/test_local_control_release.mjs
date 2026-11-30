// Release tests for Claude link (local control). The two promises that must hold
// before any release: it is off until the user turns it on, and it does nothing
// for a program without a key.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  setUp, temporary, remove, pause, filesUnder, fakeSafe, rawClient, canConnect, wire, connect
} from './helpers/local-control.mjs';

const windowsPipes = process.platform === 'win32';

/** An enabled control with one connection. */
async function enabled(options) {
  const t = setUp(options);
  await t.control.setEnabled(true);
  assert.equal(t.control.error, null);
  const made = t.control.parts.addConnection('Claude Code');
  return { ...t, key: made.key, made, parsed: wire.parseKey(made.key) };
}

/** A hand-written sign-in, so each part of it can be got wrong. */
async function tryToSignIn(endpoint, build) {
  const client = rawClient(endpoint);
  const { hello } = await client.next();
  const clientNonce = wire.newNonce();
  client.send(build({ serverNonce: hello.serverNonce, clientNonce }));
  const reply = await client.next();
  const closed = reply?.error ? await client.closed() : false;
  return { reply, closed, client, hello, clientNonce };
}

const auth = (keyId, secret) => ({ serverNonce, clientNonce }) => ({
  id: 1, method: 'auth',
  params: { keyId, clientNonce, proof: wire.proof(secret, 'client', serverNonce, clientNonce) }
});

describe('Claude link release test: off by default', () => {
  it('a new profile gets no folder, no socket, no file and no listener', async () => {
    const t = setUp();
    assert.equal(await t.control.start(), false);
    assert.equal(t.control.enabled, false);
    assert.equal(t.control.parts.server.running, false);
    assert.equal(fs.existsSync(t.folder), false, 'nothing is created');
    assert.deepEqual(filesUnder(t.userData), []);
    assert.equal(await canConnect(path.join(t.folder, 'link.sock')), false);
    await assert.rejects(connect({ key: wire.newKey().key, profile: t.userData }), { code: 'not_enabled' });
    assert.equal(t.sessions.size, 0, 'no Claude container is made');
    await t.end();
  });

  it('an upgraded profile stays off, whatever else it holds', async () => {
    const userData = temporary();
    fs.writeFileSync(path.join(userData, 'recon_containers.json'), '[]');
    fs.writeFileSync(path.join(userData, 'links.bin'), 'x');
    const t = setUp({ userData });
    assert.equal(await t.control.start(), false);
    assert.equal(fs.existsSync(t.folder), false);
    await t.end();
  });

  it('only a settings file that plainly says true turns it on', async () => {
    for (const content of ['', 'not json', '{}', '{"enabled":"true"}', '{"enabled":1}', '[true]', 'null']) {
      const t = setUp();
      fs.mkdirSync(t.folder, { recursive: true });
      fs.writeFileSync(path.join(t.folder, 'settings.json'), content);
      assert.equal(await t.control.start(), false, JSON.stringify(content));
      assert.equal(fs.existsSync(t.endpointFile), false);
      await t.end();
    }
  });

  it('turning it off removes the socket and its file and cuts live connections; it stays off after a restart', async () => {
    const t = await enabled();
    const endpoint = t.endpoint();
    const session = await t.signIn(t.key);
    assert.equal((await session.call('status')).read_only, true);
    await t.control.setEnabled(false);
    await pause(100);
    assert.equal(session.closed, true);
    assert.equal(fs.existsSync(t.endpointFile), false);
    assert.equal(await canConnect(endpoint), false);
    if (!windowsPipes) assert.equal(fs.existsSync(endpoint), false);
    const again = setUp({ userData: t.userData });
    assert.equal(await again.control.start(), false);
    await again.end();
  });

  it('quitting removes the socket at once, and the next start turns it back on', async () => {
    const t = await enabled();
    const endpoint = t.endpoint();
    t.control.shutdown(); // nothing is awaited: the app is quitting
    assert.equal(fs.existsSync(t.endpointFile), false);
    if (!windowsPipes) assert.equal(fs.existsSync(endpoint), false);
    await pause(50);
    assert.equal(await canConnect(endpoint), false);
    const again = setUp({ userData: t.userData });
    assert.equal(await again.control.start(), true);
    await (await again.signIn(t.key)).call('status');
    await again.end();
  });

  it('what a crashed run left behind is removed while it is off', async () => {
    const t = setUp();
    fs.mkdirSync(t.folder, { recursive: true });
    fs.writeFileSync(t.endpointFile, '{"protocol":1,"endpoint":"/nowhere"}');
    fs.writeFileSync(path.join(t.folder, 'link.sock'), '');
    await t.control.start();
    assert.equal(fs.existsSync(t.endpointFile), false);
    // A Windows pipe leaves no file behind
    if (!windowsPipes) assert.equal(fs.existsSync(path.join(t.folder, 'link.sock')), false);
    await t.end();
  });

  it('listens on a local socket or pipe, never a network port', async () => {
    const t = await enabled();
    const address = t.control.parts.server.server.address();
    assert.equal(typeof address, 'string', 'a TCP server would report a port');
    assert.equal(wire.validEndpoint(address), true);
    for (const bad of ['127.0.0.1:9000', 'localhost', 'http://127.0.0.1/', 9000, '\\\\otherpc\\pipe\\x']) {
      assert.equal(wire.validEndpoint(bad, 'win32'), false, String(bad));
    }
    await t.end();
  });

  it('the socket and its folder are for this account only', { skip: windowsPipes }, async () => {
    const t = await enabled();
    assert.equal(fs.statSync(t.folder).mode & 0o777, 0o700);
    assert.equal(fs.statSync(t.endpoint()).mode & 0o077, 0);
    assert.equal(fs.statSync(t.endpointFile).mode & 0o077, 0);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(t.endpointFile, 'utf8'))).sort(), ['endpoint', 'protocol', 'version']);
    await t.end();
  });

  it('a profile path too long for a socket uses a private folder instead', { skip: windowsPipes }, async () => {
    const base = temporary();
    const userData = path.join(base, 'x'.repeat(120));
    const t = await enabled({ userData });
    const endpoint = t.endpoint();
    assert.ok(Buffer.byteLength(endpoint) <= 100, endpoint);
    assert.equal(fs.statSync(path.dirname(endpoint)).mode & 0o077, 0);
    await (await t.signIn(t.key)).call('status');
    await t.end();
    remove(base);
  });
});

describe('Claude link release test: refuses without the key', () => {
  it('says only who it is before sign-in', async () => {
    const t = await enabled();
    const client = rawClient(t.endpoint());
    const first = await client.next();
    assert.deepEqual(Object.keys(first), ['hello']);
    assert.deepEqual(Object.keys(first.hello).sort(), ['app', 'protocol', 'serverNonce']);
    client.close();
    await t.end();
  });

  it('answers no method before sign-in, reveals nothing, and hangs up', async () => {
    const t = await enabled();
    for (const method of [...wire.METHODS, 'tab.open', 'vault.list', 'anything']) {
      t.control.parts.server.lockedUntil = 0;
      t.control.parts.server.failures = 0;
      const client = rawClient(t.endpoint());
      await client.next();
      client.send({ id: 7, method, params: {} });
      client.send({ id: 8, method, params: {} });
      const reply = await client.next();
      assert.deepEqual(reply, { id: 7, error: { code: 'not_authenticated', message: 'Sign in first.' } }, method);
      assert.equal(await client.closed(), true);
      assert.equal(client.lines.length, 2);
    }
    await t.end();
  });

  it('refuses no key, a wrong key, an unknown key, and a proof of the wrong shape', async () => {
    const t = await enabled();
    const { id, secret } = t.parsed;
    const cases = {
      'no params': () => ({ id: 1, method: 'auth' }),
      'wrong secret': auth(id, '1'.repeat(64)),
      'unknown id': auth('0'.repeat(12), secret),
      'unknown id, blank secret': auth('0'.repeat(12), '0'.repeat(64)),
      'short proof': () => ({ id: 1, method: 'auth', params: { keyId: id, clientNonce: wire.newNonce(), proof: 'ab' } }),
      'long proof': () => ({ id: 1, method: 'auth', params: { keyId: id, clientNonce: wire.newNonce(), proof: 'a'.repeat(200) } }),
      'proof that is not text': () => ({ id: 1, method: 'auth', params: { keyId: id, clientNonce: wire.newNonce(), proof: ['a'] } }),
      'no nonce': ({ serverNonce }) => ({ id: 1, method: 'auth', params: { keyId: id, proof: wire.proof(secret, 'client', serverNonce, '') } }),
      'the key itself': () => ({ id: 1, method: 'auth', params: { keyId: id, key: t.key } }),
      'the server’s proof': ({ serverNonce, clientNonce }) => ({
        id: 1, method: 'auth', params: { keyId: id, clientNonce, proof: wire.proof(secret, 'server', serverNonce, clientNonce) }
      })
    };
    for (const [name, build] of Object.entries(cases)) {
      t.control.parts.server.lockedUntil = 0;
      t.control.parts.server.failures = 0;
      const { reply, closed } = await tryToSignIn(t.endpoint(), build);
      assert.equal(reply.error.code, 'key_refused', name);
      assert.equal(reply.result, undefined, name);
      assert.equal(closed, true, name);
    }
    await t.end();
  });

  it('a recorded sign-in can’t be played back', async () => {
    const t = await enabled();
    const first = await tryToSignIn(t.endpoint(), auth(t.parsed.id, t.parsed.secret));
    assert.ok(first.reply.result);
    const recorded = {
      id: 1, method: 'auth',
      params: {
        keyId: t.parsed.id, clientNonce: first.clientNonce,
        proof: wire.proof(t.parsed.secret, 'client', first.hello.serverNonce, first.clientNonce)
      }
    };
    first.client.close();
    const replay = await tryToSignIn(t.endpoint(), () => recorded);
    assert.equal(replay.reply.error.code, 'key_refused');
    await t.end();
  });

  it('five failures lock sign-in for 30 seconds, even for the right key, without flooding the log', async () => {
    let clock = 1_000_000;
    const t = await enabled({ serverOptions: { now: () => clock } });
    for (let i = 0; i < 5; i++) await tryToSignIn(t.endpoint(), auth(t.parsed.id, '2'.repeat(64)));
    await assert.rejects(t.signIn(t.key), { code: 'rate_limited' });
    const before = t.control.parts.log.list(2000).length;
    for (let i = 0; i < 20; i++) await tryToSignIn(t.endpoint(), auth(t.parsed.id, '2'.repeat(64)));
    assert.equal(t.control.parts.log.list(2000).length, before, 'refusals while locked add nothing');
    assert.ok(t.control.parts.log.list().some(e => /locked for 30 seconds/.test(e.reason)));
    clock += 29_000;
    await assert.rejects(t.signIn(t.key), { code: 'rate_limited' });
    clock += 2_000;
    await (await t.signIn(t.key)).call('status');
    await t.end();
  });

  it('asking without signing in counts towards the same lock', async () => {
    const t = await enabled();
    for (let i = 0; i < 5; i++) {
      const client = rawClient(t.endpoint());
      await client.next();
      client.send({ id: 1, method: 'tabs.list' });
      await client.closed();
    }
    await assert.rejects(t.signIn(t.key), { code: 'rate_limited' });
    await t.end();
  });

  it('drops a program that says nothing, and several of them can’t keep others out', async () => {
    const t = await enabled({ serverOptions: { authTimeout: 300 } });
    const quiet = rawClient(t.endpoint());
    await quiet.next();
    assert.equal(await quiet.closed(2000), true);
    const many = Array.from({ length: 12 }, () => rawClient(t.endpoint()));
    await Promise.all(many.map(c => c.next()));
    await (await t.signIn(t.key)).call('status');
    many.forEach(c => c.close());
    await t.end();
  });

  it('drops a line that is too long or isn’t JSON', async () => {
    const t = await enabled();
    for (const junk of ['x'.repeat(wire.MAX_REQUEST_LINE + 10), 'GET / HTTP/1.1', '[1]', '"auth"']) {
      const client = rawClient(t.endpoint());
      await client.next();
      client.send(junk);
      assert.equal(await client.closed(), true);
    }
    await t.end();
  });

  it('revoking cuts a live connection, and the key stops working', async () => {
    const t = await enabled();
    const session = await t.signIn(t.key);
    await session.call('status');
    assert.equal(t.control.parts.revoke(t.made.id), true);
    await pause(100);
    assert.equal(session.closed, true);
    await assert.rejects(session.call('status'));
    await assert.rejects(t.signIn(t.key), { code: 'key_refused' });
    await t.end();
  });

  it('one connection’s key keeps working when another is revoked', async () => {
    const t = await enabled();
    const other = t.control.parts.addConnection('Terminal');
    t.control.parts.revoke(t.made.id);
    await (await t.signIn(other.key)).call('status');
    await t.end();
  });
});

describe('Claude link release test: the key stays where it belongs', () => {
  it('is never sent to the browser', async () => {
    const t = await enabled();
    const heard = [];
    const relay = net.createServer((client) => {
      const real = net.connect(t.endpoint());
      client.on('data', (d) => { heard.push(String(d)); real.write(d); });
      real.on('data', (d) => { heard.push(String(d)); client.write(d); });
      client.on('close', () => real.destroy());
      real.on('error', () => {});
      client.on('error', () => {});
    });
    const address = windowsPipes ? `\\\\.\\pipe\\rb-test-relay-${process.pid}` : path.join(t.userData, 'relay.sock');
    await new Promise(r => relay.listen(address, r));
    const session = await connect({ key: t.key, endpoint: address });
    await session.call('status');
    session.close();
    relay.close();
    const everything = heard.join('');
    assert.ok(everything.includes(t.parsed.id));
    assert.equal(everything.includes(t.parsed.secret), false);
    await t.end();
  });

  it('a program pretending to be the browser learns nothing it can use, and gets no request', async () => {
    const folder = temporary();
    const address = windowsPipes ? `\\\\.\\pipe\\rb-test-fake-${process.pid}` : path.join(folder, 'fake.sock');
    const received = [];
    const fake = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.write(`${JSON.stringify({ hello: { app: 'recon-browser', protocol: 1, serverNonce: wire.newNonce() } })}\n`);
      socket.on('data', (d) => {
        received.push(String(d));
        socket.write(`${JSON.stringify({ id: 1, result: { proof: 'f'.repeat(64), permissions: ['read'] } })}\n`);
      });
    });
    await new Promise(r => fake.listen(address, r));
    const { key } = wire.newKey();
    await assert.rejects(connect({ key, endpoint: address }), { code: 'key_refused' });
    await pause(50);
    assert.equal(received.length, 1, 'only the sign-in was sent');
    assert.equal(received.join('').includes(wire.parseKey(key).secret), false);
    fake.close();
    remove(folder);
  });

  it('is saved only scrambled by the safe store, and is not in the log or any other file', async () => {
    const t = await enabled();
    await (await t.signIn(t.key)).call('status');
    for (const { file, text } of filesUnder(t.userData)) {
      assert.equal(text.includes(t.parsed.secret), false, file);
    }
    assert.equal(JSON.stringify(t.control.parts.state(1)).includes(t.parsed.secret), false, 'nor sent to the window again');
    assert.equal(JSON.stringify(t.control.parts.log.list()).includes(t.parsed.secret), false);
    await t.end();
  });

  it('without a safe store, nothing about it is written, and it ends with the app', async () => {
    const t = await enabled({ safe: fakeSafe(false) });
    await (await t.signIn(t.key)).call('status');
    assert.equal(fs.existsSync(path.join(t.folder, 'connections.bin')), false);
    for (const { file, text } of filesUnder(t.userData)) assert.equal(text.includes(t.parsed.secret), false, file);
    assert.equal(t.control.parts.state(1).keysKept, false);
    t.control.shutdown();
    const again = setUp({ userData: t.userData, safe: fakeSafe(false) });
    await again.control.start();
    await assert.rejects(again.signIn(t.key), { code: 'key_refused' });
    await again.end();
  });

  it('a connections file that can’t be opened is left as it is', async () => {
    const t = await enabled();
    const file = path.join(t.folder, 'connections.bin');
    t.control.shutdown();
    const kept = fs.readFileSync(file);
    const locked = { ...fakeSafe(), decrypt: () => { throw new Error('keyring is locked'); } };
    const again = setUp({ userData: t.userData, safe: locked });
    await again.control.start();
    again.control.parts.addConnection('New one');
    assert.deepEqual(fs.readFileSync(file), kept);
    await again.end();
  });

  it('a pipe that can’t be locked down leaves the feature off, with nothing listening', async () => {
    let connectedDuringLock = null;
    const t = setUp({
      serverOptions: {
        mustLock: true,
        harden: async (endpoint) => {
          const early = rawClient(endpoint);
          connectedDuringLock = { greeted: await early.next(300), endpoint, early };
          throw new Error('PowerShell is not allowed here');
        }
      }
    });
    await t.control.setEnabled(true);
    assert.equal(t.control.enabled, false);
    assert.match(t.control.error, /stays off.*PowerShell is not allowed here/);
    assert.equal(connectedDuringLock.greeted, null, 'nothing is said to anyone before the lock is in place');
    assert.equal(await connectedDuringLock.early.closed(2000), true);
    assert.equal(await canConnect(connectedDuringLock.endpoint), false);
    assert.equal(fs.existsSync(t.endpointFile), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(t.folder, 'settings.json'), 'utf8')).enabled, false);
    await t.end();
  });
});
