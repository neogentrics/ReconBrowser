'use strict';
/**
 * The private tunnel, seen from the browser.
 *
 * A small program (tunnel-helper/, written in Go, the same WireGuard that WireGuard's own apps use) runs the tunnel
 * and a proxy on this computer only. The browser sends every request to that proxy and nothing else, so what leaves
 * the computer is the encrypted tunnel traffic.
 *
 * Rules this file keeps:
 *  - Closed first. Before the helper even starts, every session is set to a proxy that does not exist. The real
 *    proxy is only put on once the server has answered, and the block goes back the moment it stops answering,
 *    the helper stops, or anything unexpected happens. There is no setting that turns this off.
 *  - Only "Disconnect", pressed by the person, goes back to normal browsing.
 *  - The key reaches the helper on its standard input, never a file or a command line (other programs can read
 *    those). The proxy's password is made for this run and lives in memory here and there.
 *  - If this program ends, the helper's input closes and the helper ends with it.
 */
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const childProcess = require('child_process');

const READY_TIMEOUT_MS = 15000;
const STOP_GRACE_MS = 2000;

function helperFileName(platform = process.platform) {
  return platform === 'win32' ? 'recon-tunnel.exe' : 'recon-tunnel';
}

/** Where the helper is: in the packaged app, next to the other resources; from a checkout, where it is built. */
function findHelper({ platform = process.platform, arch = process.arch, resourcesPath = process.resourcesPath, root = path.join(__dirname, '..', '..', '..'), exists = fs.existsSync } = {}) {
  const os = { win32: 'win', darwin: 'mac', linux: 'linux' }[platform];
  if (!os) return null;
  const file = helperFileName(platform);
  const candidates = [];
  if (resourcesPath) candidates.push(path.join(resourcesPath, 'tunnel', file));
  candidates.push(path.join(root, 'tunnel-helper', 'bin', `${os}-${arch === 'arm64' ? 'arm64' : 'x64'}`, file));
  return candidates.find(c => exists(c)) || null;
}

class TunnelManager extends EventEmitter {
  /**
   * @param {object} options
   * @param {string|null} options.helperPath where the helper program is (null: not part of this copy)
   * @param {(rule: {kind:'off'|'block'|'proxy', rules?: string}) => Promise<void>} options.applyRule puts a rule on every session
   */
  constructor({ helperPath, applyRule, spawn = childProcess.spawn, randomBytes = crypto.randomBytes } = {}) {
    super();
    this.helperPath = helperPath || null;
    this.applyRule = applyRule || (async () => {});
    this.spawn = spawn;
    this.randomBytes = randomBytes;
    this.child = null;
    this.port = 0;
    this.login = null;
    this.rule = { kind: 'off' };
    this.work = Promise.resolve(); // changes to the sessions happen one at a time, in order
    this.run = 0; // which start this is, so a late message from an old helper is ignored
    this.state = { state: 'off', message: '', handshake: 0, since: Date.now(), coversEverything: true };
  }

  available() { return Boolean(this.helperPath); }

  /** True from the moment the person asks to connect until they disconnect. The block is on for all of it. */
  isActive() { return this.state.state !== 'off'; }

  status() { return { ...this.state, available: this.available() }; }

  currentRule() { return this.rule; }

  /** The answer for the app's login event: only this run's proxy, only on this computer. */
  proxyLogin(authInfo) {
    if (!this.login || !authInfo || !authInfo.isProxy) return null;
    if (authInfo.host !== '127.0.0.1' || authInfo.port !== this.port) return null;
    return this.login;
  }

  set(state, message = '', extra = {}) {
    this.state = { ...this.state, ...extra, state, message, since: Date.now() };
    this.emit('status', this.status());
  }

  /** Puts a rule on every session, after the one before it has finished. */
  setRule(rule) {
    this.rule = rule;
    this.work = this.work.then(() => this.applyRule(rule)).catch(err => {
      this.emit('log', `could not apply the tunnel rule: ${err.message}`);
    });
    return this.work;
  }

  async connect(configText) {
    if (!this.available()) {
      this.set('error', 'The private tunnel is not part of this copy of Recon Browser.');
      return this.status();
    }
    if (typeof configText !== 'string' || !configText.trim()) {
      this.set('error', 'There is no configuration to connect with.');
      return this.status();
    }
    if (this.isActive()) await this.disconnect();
    const run = ++this.run;
    this.set('starting', 'Starting the tunnel…');
    await this.setRule({ kind: 'block' });
    this.login = { user: 'recon', password: this.randomBytes(24).toString('base64url') };
    let child;
    try {
      child = this.spawn(this.helperPath, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch (err) {
      return this.fail(run, 'The tunnel program could not be started.');
    }
    this.child = child;
    child.on('error', () => this.fail(run, 'The tunnel program could not be started.'));
    child.on('exit', () => {
      if (run !== this.run || this.child !== child) return;
      this.child = null;
      this.fail(run, 'The tunnel program stopped. The browser stays blocked until you reconnect or disconnect.');
    });
    let buffered = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buffered += chunk;
      let end;
      while ((end = buffered.indexOf('\n')) >= 0) {
        const line = buffered.slice(0, end);
        buffered = buffered.slice(end + 1);
        this.onLine(run, line);
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.write(JSON.stringify({ config: configText, user: this.login.user, password: this.login.password }) + '\n');
    const ready = new Promise(resolve => {
      this.onReady = resolve;
      setTimeout(() => resolve(false), READY_TIMEOUT_MS).unref?.();
    });
    if (!await ready && run === this.run && this.state.state === 'starting') {
      return this.fail(run, 'The tunnel did not start in time.');
    }
    return this.status();
  }

  onLine(run, line) {
    if (run !== this.run) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.event === 'ready') {
      this.port = Number(message.port) || 0;
      this.set('connecting', 'Waiting for your home server to answer…', { coversEverything: message.coversEverything !== false });
      if (this.onReady) this.onReady(true);
    } else if (message.event === 'state') {
      if (message.state === 'connected') {
        this.set('connected', '', { handshake: Number(message.handshake) || 0 });
        this.setRule({ kind: 'proxy', rules: `http://127.0.0.1:${this.port}` });
      } else if (message.state === 'lost') {
        this.setRule({ kind: 'block' });
        this.set('lost', 'The home server stopped answering. Nothing loads until it does.');
      } else {
        this.set('connecting', 'Waiting for your home server to answer…');
      }
    } else if (message.event === 'error') {
      this.fail(run, String(message.message || 'The tunnel stopped.'));
    }
  }

  /** The tunnel is not working. The browser stays blocked: only Disconnect lets it out. */
  fail(run, message) {
    if (run !== this.run) return this.status();
    this.setRule({ kind: 'block' });
    this.set('error', message);
    if (this.onReady) this.onReady(false);
    this.stopChild();
    return this.status();
  }

  stopChild() {
    const child = this.child;
    this.child = null;
    this.port = 0;
    this.login = null;
    if (!child) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => { try { child.kill(); } catch {} resolve(); }, STOP_GRACE_MS);
      child.once('exit', done);
      try {
        child.stdin.write(JSON.stringify({ command: 'stop' }) + '\n');
        child.stdin.end();
      } catch { try { child.kill(); } catch {} }
    });
  }

  /** The person pressed Disconnect: stop the helper, then go back to the way the browser was set before. */
  async disconnect() {
    this.run++;
    await this.stopChild();
    await this.setRule({ kind: 'off' });
    this.set('off', '', { handshake: 0 });
    return this.status();
  }

  /** The app is closing: end the helper now. (If this does not run, the helper ends when its input closes.) */
  shutdown() {
    this.run++;
    const child = this.child;
    this.child = null;
    if (child) { try { child.kill(); } catch {} }
  }
}

module.exports = { TunnelManager, findHelper, helperFileName };
