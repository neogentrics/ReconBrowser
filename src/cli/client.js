'use strict';

/** Connects to a running Recon Browser that has Claude link (local control) on. */

const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {
  PROTOCOL, APP, MAX_LINE, LinkError, parseKey, newNonce, validNonce, proof, sameProof, readLines,
  validEndpoint, cleanLine
} = require('./wire');

const CONNECT_MS = 5_000;
const CALL_MS = 30_000;

/** The browser's own data folder, where a normal install keeps it. */
function defaultProfile({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Recon Browser');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Recon Browser');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Recon Browser');
}

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** Where the browser is listening. The file exists only while Claude link is on. */
function readEndpoint(profile, platform = process.platform) {
  const folder = path.join(profile, 'local-control');
  const found = readJson(path.join(folder, 'endpoint.json'));
  if (!found) {
    if (readJson(path.join(folder, 'settings.json'))?.enabled === true) {
      throw new LinkError('not_running', 'Recon Browser isn’t running.');
    }
    throw new LinkError('not_enabled', 'Claude link is off. Turn it on in Recon Browser: Settings → Claude link.');
  }
  if (found.protocol !== PROTOCOL || !validEndpoint(found.endpoint, platform)) {
    throw new LinkError('failed', 'This tool and Recon Browser don’t speak the same version of Claude link.');
  }
  return found.endpoint;
}

/**
 * Signs in and returns a session. The key is never sent: each end proves it has
 * it, and nothing else is sent until the browser has proved it.
 */
function connect({ key, profile = defaultProfile(), endpoint, timeout = CONNECT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = parseKey(key);
    if (!parsed) throw new LinkError('key_refused', 'That isn’t a Claude link key.');
    const address = endpoint || readEndpoint(profile);
    const socket = net.connect(address);
    const waiting = new Map();
    const clientNonce = newNonce();
    let serverNonce = null;
    let nextId = 2;
    let signedIn = false;
    let over = null;
    let onClose = () => {};

    const timer = setTimeout(() => fail(new LinkError('timed_out', 'Recon Browser didn’t answer.')), timeout);

    function fail(error) {
      if (over) return;
      over = error;
      clearTimeout(timer);
      socket.destroy();
      for (const { reject: refuse, timer: t } of waiting.values()) { clearTimeout(t); refuse(error); }
      waiting.clear();
      if (!signedIn) reject(error);
      onClose(error);
    }

    const send = (message) => socket.write(`${JSON.stringify(message)}\n`);

    const session = {
      permissions: [],
      get closed() { return Boolean(over); },
      onClose(listener) { onClose = listener; },
      call(method, params = {}, wait = CALL_MS) {
        return new Promise((done, refuse) => {
          if (over) return refuse(over);
          const id = nextId++;
          const t = setTimeout(() => {
            waiting.delete(id);
            refuse(new LinkError('timed_out', 'Recon Browser didn’t answer.'));
          }, wait);
          waiting.set(id, { resolve: done, reject: refuse, timer: t });
          send({ id, method, params });
        });
      },
      close() { fail(new LinkError('closed', 'The connection is closed.')); }
    };

    socket.on('error', (err) => fail(err.code === 'EACCES' || err.code === 'EPERM'
      ? new LinkError('not_allowed', 'This account may not connect to that Recon Browser.')
      : new LinkError('not_running', 'Recon Browser isn’t running.')));
    socket.on('close', () => fail(new LinkError('closed', 'Recon Browser closed the connection.')));

    readLines(socket, MAX_LINE, (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return fail(new LinkError('failed', 'Unreadable reply.')); }

      if (serverNonce === null) {
        const hello = message?.hello;
        if (hello?.app !== APP || hello.protocol !== PROTOCOL || !validNonce(hello.serverNonce)) {
          return fail(new LinkError('failed', 'Something else answered where Recon Browser should be.'));
        }
        serverNonce = hello.serverNonce;
        return send({
          id: 1,
          method: 'auth',
          params: { keyId: parsed.id, clientNonce, proof: proof(parsed.secret, 'client', serverNonce, clientNonce) }
        });
      }

      const failure = message?.error
        ? new LinkError(cleanLine(message.error.code, 40) || 'failed', cleanLine(message.error.message) || 'Recon Browser couldn’t do that.')
        : null;

      if (!signedIn) {
        if (failure) return fail(failure);
        if (message?.id !== 1 || !sameProof(message.result?.proof, proof(parsed.secret, 'server', clientNonce, serverNonce))) {
          return fail(new LinkError('key_refused', 'The program that answered doesn’t have this key. It may not be Recon Browser.'));
        }
        signedIn = true;
        clearTimeout(timer);
        session.permissions = Array.isArray(message.result.permissions) ? message.result.permissions : [];
        return resolve(session);
      }

      const pending = waiting.get(message?.id);
      if (!pending) return;
      waiting.delete(message.id);
      clearTimeout(pending.timer);
      if (failure) pending.reject(failure);
      else pending.resolve(message.result);
    }, () => fail(new LinkError('too_big', 'Recon Browser sent too much.')));
  });
}

module.exports = { connect, defaultProfile, readEndpoint };
