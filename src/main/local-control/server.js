'use strict';

/**
 * The local control server: a unix socket, or a named pipe on Windows. There is
 * no network port, and nothing listens until the user turns the feature on.
 * Nothing but sign-in is answered before sign-in. Has no Electron import.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {
  PROTOCOL, APP, METHODS, MAX_LINE, MAX_REQUEST_LINE, LinkError,
  newNonce, validNonce, proof, sameProof, readLines, cleanLine
} = require('../../cli/wire');
const { lockPipe } = require('./win-pipe');

const AUTH_MS = 10_000;
const MAX_CLIENTS = 16;
const MAX_UNSIGNED = 4;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 30_000;
const MAX_QUEUED = 8;
const PER_MINUTE = { all: 120, 'tab.screenshot': 30 };
const SOCKET_PATH_LIMIT = 100; // longer unix socket paths fail

const shortHash = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);

/** A folder only this account can use, for when the profile's path is too long. */
function privateRuntimeFolder(env) {
  const folder = path.join(env.XDG_RUNTIME_DIR || os.tmpdir(), `rt-lc-${process.getuid()}`);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const found = fs.lstatSync(folder);
  if (!found.isDirectory() || found.uid !== process.getuid() || (found.mode & 0o077) !== 0) {
    throw new LinkError('failed', `${folder} is not private to your account.`);
  }
  return folder;
}

function endpointFor(folder, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    // New every time, so the name can't be taken before Claude link starts
    return `\\\\.\\pipe\\rt-local-control-${shortHash(folder.toLowerCase())}-${crypto.randomBytes(8).toString('hex')}`;
  }
  const near = path.join(folder, 'link.sock');
  if (Buffer.byteLength(near) <= SOCKET_PATH_LIMIT) return near;
  return path.join(privateRuntimeFolder(env), `${shortHash(folder)}.sock`);
}

class LocalControlServer {
  /**
   * @param {object} o
   * @param {string} o.folder       <userData>/local-control
   * @param {object} o.connections  a Connections store
   * @param {object} o.log          an ActivityLog
   * @param {(method, params, connection) => Promise<{result, target?, size?}>} o.api
   * @param {() => void} [o.onChange]  who is connected has changed
   */
  constructor({ folder, version = '0', platform = process.platform, connections, log, api, onChange = () => {},
    harden = lockPipe, mustLock = platform === 'win32', now = Date.now, authTimeout = AUTH_MS }) {
    Object.assign(this, { folder, version, platform, connections, log, api, onChange, harden, mustLock, now, authTimeout });
    this.endpointFile = path.join(folder, 'endpoint.json');
    this.server = null;
    this.endpoint = null;
    this.clients = new Set();
    this.failures = 0;
    this.lockedUntil = 0;
    this.recent = new Map(); // connection id -> [{ at, method }]
    this.limited = new Set(); // connections whose rate limit is already in the log
  }

  get running() {
    return Boolean(this.server);
  }

  /** Removes what a run that ended badly may have left. Creates nothing. */
  cleanup() {
    fs.rmSync(this.endpointFile, { force: true });
    if (this.platform !== 'win32') fs.rmSync(path.join(this.folder, 'link.sock'), { force: true });
  }

  async start() {
    if (this.server) return;
    fs.mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    if (this.platform !== 'win32') fs.chmodSync(this.folder, 0o700);
    this.cleanup();
    const endpoint = endpointFor(this.folder, this.platform);
    if (this.platform !== 'win32') fs.rmSync(endpoint, { force: true });

    let ready = false;
    const early = new Set(); // connected before the endpoint was locked down: never served
    const server = net.createServer((socket) => {
      socket.on('error', () => {});
      if (!ready) {
        early.add(socket);
        socket.once('close', () => early.delete(socket));
        return;
      }
      this.serve(socket);
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(endpoint, resolve);
    });
    server.removeAllListeners('error');
    server.on('error', () => {});

    try {
      // A Windows pipe needs its access list replaced; a socket file only its mode
      if (this.platform !== 'win32') fs.chmodSync(endpoint, 0o600);
      if (this.mustLock) await this.harden(endpoint);
    } catch (err) {
      for (const socket of early) socket.destroy();
      server.close();
      if (this.platform !== 'win32') fs.rmSync(endpoint, { force: true });
      throw new LinkError('failed', `Its connection point couldn’t be locked down, so it stays off (${cleanLine(err.message, 200)}).`);
    }

    for (const socket of early) socket.destroy();
    ready = true;
    this.server = server;
    this.endpoint = endpoint;
    // Tells programs on this account where to connect. It holds nothing secret.
    fs.writeFileSync(this.endpointFile,
      `${JSON.stringify({ protocol: PROTOCOL, endpoint, version: this.version }, null, 2)}\n`, { mode: 0o600 });
  }

  /** Everything is gone when this returns, so it is also used while quitting. */
  stopNow() {
    const server = this.server;
    const endpoint = this.endpoint;
    this.server = null;
    this.endpoint = null;
    fs.rmSync(this.endpointFile, { force: true });
    for (const client of [...this.clients]) this.disconnect(client);
    if (server) server.close();
    if (endpoint && this.platform !== 'win32') fs.rmSync(endpoint, { force: true });
    this.failures = 0;
    this.lockedUntil = 0;
    this.recent.clear();
    this.limited.clear();
  }

  async stop() {
    this.stopNow();
  }

  /** Who is connected and signed in, one entry per connection. */
  connected() {
    const found = new Map();
    for (const client of this.clients) {
      if (client.connection) found.set(client.connection.id, client.connection);
    }
    return [...found.values()];
  }

  disconnect(client) {
    if (!this.clients.delete(client)) return;
    clearTimeout(client.timer);
    client.socket.destroy();
    if (client.connection) this.onChange();
  }

  drop(connectionId) {
    for (const client of [...this.clients]) {
      if (client.connection?.id === connectionId) this.disconnect(client);
    }
  }

  dropAll() {
    for (const client of [...this.clients]) this.disconnect(client);
  }

  serve(socket) {
    if (this.clients.size >= MAX_CLIENTS) return socket.destroy();
    const unsigned = [...this.clients].filter(c => !c.connection);
    // A program that never signs in must not keep others out
    if (unsigned.length >= MAX_UNSIGNED) this.disconnect(unsigned[0]);

    const client = { socket, serverNonce: newNonce(), connection: null, queue: Promise.resolve(), queued: 0, timer: null };
    this.clients.add(client);
    client.timer = setTimeout(() => this.disconnect(client), this.authTimeout);
    socket.on('close', () => this.disconnect(client));
    this.send(client, { hello: { app: APP, protocol: PROTOCOL, serverNonce: client.serverNonce } });

    readLines(socket, MAX_REQUEST_LINE, (line) => {
      if (!this.clients.has(client)) return;
      let message;
      try { message = JSON.parse(line); } catch { return this.disconnect(client); }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return this.disconnect(client);
      if (!client.connection) return this.signIn(client, message);
      this.enqueue(client, message);
    }, () => this.disconnect(client));
  }

  send(client, message) {
    if (!client.socket.destroyed) client.socket.write(`${JSON.stringify(message)}\n`);
  }

  /** Answers, then closes. */
  refuse(client, id, code, message) {
    clearTimeout(client.timer);
    this.clients.delete(client);
    if (!client.socket.destroyed) client.socket.end(`${JSON.stringify({ id, error: { code, message } })}\n`);
    setTimeout(() => client.socket.destroy(), 1000).unref();
  }

  /** Counts towards the lockout. While locked, nothing more is logged, so refusals can't push real entries out. */
  failedSignIn(client, id, code, message, reason, who = 'unknown program') {
    this.log.add({ connection: who, action: 'sign in', result: 'refused', reason });
    if (++this.failures >= MAX_FAILURES) {
      this.failures = 0;
      this.lockedUntil = this.now() + LOCKOUT_MS;
      this.log.add({ connection: 'any program', action: 'sign in', result: 'refused', reason: `${MAX_FAILURES} failures: sign-in locked for 30 seconds` });
    }
    this.refuse(client, id, code, message);
  }

  signIn(client, { id, method, params }) {
    if (this.now() < this.lockedUntil) {
      return this.refuse(client, id, 'rate_limited', 'Too many failed sign-ins. Wait 30 seconds.');
    }
    if (method !== 'auth') {
      return this.failedSignIn(client, id, 'not_authenticated', 'Sign in first.',
        `asked for ${cleanLine(method, 40) || 'something'} without signing in`);
    }
    const { keyId, clientNonce } = params || {};
    const connection = typeof keyId === 'string' ? this.connections.find(keyId) : null;
    // An unknown key is checked the same way, and answered the same way
    const secret = connection?.secret || '0'.repeat(64);
    const expected = proof(secret, 'client', client.serverNonce, validNonce(clientNonce) ? clientNonce : '');
    const right = sameProof(params?.proof, expected);
    if (!connection || !validNonce(clientNonce) || !right) {
      return this.failedSignIn(client, id, 'key_refused', 'That key isn’t accepted. It may have been revoked.',
        'key not accepted', connection?.name);
    }
    this.failures = 0;
    clearTimeout(client.timer);
    client.connection = { id: connection.id, name: connection.name };
    this.connections.touch(connection.id);
    this.send(client, {
      id,
      result: {
        proof: proof(connection.secret, 'server', clientNonce, client.serverNonce),
        permissions: [...connection.permissions]
      }
    });
    this.onChange();
  }

  enqueue(client, message) {
    if (client.queued >= MAX_QUEUED) {
      return this.send(client, { id: message.id, error: { code: 'busy', message: 'Too many requests at once.' } });
    }
    client.queued++;
    client.queue = client.queue
      .then(() => this.answer(client, message))
      .catch((err) => console.error('[Claude link]', err.message))
      .finally(() => { client.queued--; });
  }

  tooOften(connectionId, method) {
    const from = this.now() - 60_000;
    const list = (this.recent.get(connectionId) || []).filter(e => e.at > from);
    const over = list.length >= PER_MINUTE.all ||
      (PER_MINUTE[method] && list.filter(e => e.method === method).length >= PER_MINUTE[method]);
    if (!over) list.push({ at: this.now(), method });
    this.recent.set(connectionId, list);
    return over;
  }

  /** Revoked, or the connection ended, while we were working on it. */
  gone(client) {
    return !this.clients.has(client) || !this.connections.find(client.connection.id);
  }

  async answer(client, { id, method, params }) {
    if (this.gone(client)) return this.disconnect(client);
    const connection = client.connection;
    const event = { connection: connection.name, action: cleanLine(method, 40) || 'unreadable request' };
    let reply;
    try {
      if (!METHODS.includes(method)) throw new LinkError('unknown_method', 'Recon Browser doesn’t have that method.');
      if (!this.connections.find(connection.id).permissions.includes('read')) {
        throw new LinkError('not_allowed', 'This connection may not do that.');
      }
      if (this.tooOften(connection.id, method)) throw new LinkError('rate_limited', 'Too many requests. Wait a minute.');
      this.limited.delete(connection.id);
      const done = await this.api(method, params && typeof params === 'object' ? params : {}, connection);
      if (this.gone(client)) return this.disconnect(client);
      reply = { id, result: done.result };
      if (Buffer.byteLength(JSON.stringify(reply)) >= MAX_LINE) throw new LinkError('too_big', 'The reply is too big to send.');
      this.connections.touch(connection.id);
      this.log.add({ ...event, target: done.target, size: done.size, result: 'done' });
    } catch (err) {
      const known = err instanceof LinkError;
      if (!known) console.error('[Claude link] A request failed:', err);
      const error = known ? { code: err.code, message: err.message } : { code: 'failed', message: 'Recon Browser couldn’t do that.' };
      // A run of rate-limited calls is one entry, so it can't push the others out
      if (error.code !== 'rate_limited' || !this.limited.has(connection.id)) {
        this.log.add({ ...event, target: err.target, result: 'refused', reason: `${error.code}: ${error.message}` });
      }
      if (error.code === 'rate_limited') this.limited.add(connection.id);
      reply = { id, error };
    }
    this.send(client, reply);
  }
}

module.exports = { LocalControlServer, endpointFor, AUTH_MS, MAX_FAILURES, LOCKOUT_MS };
