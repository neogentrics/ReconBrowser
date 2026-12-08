// Stand-ins for the parts of Electron that local control is given. The server,
// the sockets, the key store and the client are the real ones.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const { createLocalControl, CLAUDE_PARTITION } = require('../../src/main/local-control');
export const { NetGuard } = require('../../src/main/local-control/net-guard');
export const wire = require('../../src/cli/wire');
export const { connect, readEndpoint } = require('../../src/cli/client');

export const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rb-lc-'));
export const remove = (folder) => fs.rmSync(folder, { recursive: true, force: true });
export const pause = (ms) => new Promise(r => setTimeout(r, ms));

/** Every file under a folder, with its bytes as text. */
export function filesUnder(folder) {
  const found = [];
  if (!fs.existsSync(folder)) return found;
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(full));
    else if (entry.isFile()) found.push({ file: full, text: fs.readFileSync(full, 'latin1') });
  }
  return found;
}

/** A safe store that scrambles, so a test can tell it was used. */
export const fakeSafe = (available = true) => ({
  available: () => available,
  encrypt: (text) => Buffer.from(Buffer.from(text).map(b => b ^ 0x5a)),
  decrypt: (data) => Buffer.from(data.map(b => b ^ 0x5a)).toString()
});

export function fakeSession({ persistent = true, proxy = 'DIRECT', hosts = {} } = {}) {
  const listeners = {};
  const looked = [];
  return {
    looked,
    listeners,
    cleared: 0,
    isPersistent: () => persistent,
    resolveProxy: async () => proxy,
    resolveHost: async (host) => {
      looked.push(host);
      const addresses = Object.hasOwn(hosts, host) ? hosts[host] : (/^[\d.]+$/.test(host) ? [host] : ['93.184.216.34']);
      if (addresses === null) throw new Error('ERR_NAME_NOT_RESOLVED');
      return { endpoints: addresses.map(address => ({ address })) };
    },
    webRequest: {
      onBeforeRequest: (fn) => { listeners.before = fn; },
      onHeadersReceived: (fn) => { listeners.headers = fn; }
    },
    async clearStorageData() { this.cleared++; },
    async clearCache() {},
    async clearAuthCache() {}
  };
}

export const picture = (width = 800, height = 600) => ({
  getSize: () => ({ width, height }),
  isEmpty: () => false,
  resize: ({ width: w, height: h }) => picture(w, h),
  toPNG: () => Buffer.from(`PNG ${width}x${height}`),
  toJPEG: () => Buffer.from('JPEG')
});

let nextContentsId = 100;

/** A tab. `page` is what the isolated world would find. */
export class FakeTab extends EventEmitter {
  constructor({ url = 'https://site.example/article', title = 'An article', text = 'Hello from the page.', session = fakeSession(), windowKey = 1 } = {}) {
    super();
    this.id = nextContentsId++;
    this.session = session;
    this.hostWebContents = { id: windowKey };
    this.url = url;
    this.title = title;
    this.text = text;
    this.frames = [];
    this.destroyed = false;
    this.scripts = [];
    this.capture = async () => picture();
    this.evaluate = null;
  }

  getType() { return 'webview'; }
  getURL() { return this.url; }
  getTitle() { return this.title; }
  isDestroyed() { return this.destroyed; }
  get mainFrame() { return { framesInSubtree: [this.url, ...this.frames].map(url => ({ url })) }; }
  capturePage() { return this.capture(); }

  async executeJavaScriptInIsolatedWorld(world, scripts) {
    this.scripts.push({ world, code: scripts[0].code });
    if (this.evaluate) return this.evaluate();
    const url = new URL(this.url);
    return { origin: url.origin, url: this.url, title: this.title, total: this.text.length, text: this.text };
  }

  navigate(url, { inPage = false } = {}) {
    this.emit('did-start-navigation', { isMainFrame: true, url });
    this.url = url;
    this.emit(inPage ? 'did-navigate-in-page' : 'did-navigate', {}, url);
  }

  destroy() {
    this.destroyed = true;
    this.emit('destroyed');
  }
}

export function fakeWindow(id) {
  const win = new EventEmitter();
  win.sent = [];
  win.webContents = { id, send: (channel, payload) => win.sent.push([channel, payload]) };
  win.visible = true;
  win.minimized = false;
  win.isVisible = () => win.visible;
  win.isMinimized = () => win.minimized;
  return win;
}

/** A whole local control, as main/index.js builds it, in a temporary profile. */
export function setUp({ userData = temporary(), safe = fakeSafe(), answer = 0, subnets = () => null, serverOptions = {}, env = {}, confirm = async () => ({ ok: true }) } = {}) {
  const tabs = new Map();
  const wins = [fakeWindow(1), fakeWindow(2)];
  const sessions = new Map();
  const asked = [];
  const ipcHandlers = new Map();
  const ipcListeners = new Map();
  const checkedByShields = [];
  const world = { answer };
  const control = createLocalControl({
    userData,
    version: '9.9.9',
    safe,
    fromPartition: (name) => {
      if (!sessions.has(name)) sessions.set(name, fakeSession({ persistent: !name.startsWith('recon_') }));
      return sessions.get(name);
    },
    contentsFromId: (id) => tabs.get(id) || null,
    windows: { all: () => wins },
    ask: async (_win, options) => { asked.push(options); return { response: await world.answer }; },
    protectSession: () => {},
    checkRequest: (details, callback) => { checkedByShields.push(details.url); callback({ cancel: false }); },
    cli: { path: '/opt/Recon Browser/resources/cli/reconbrowser.js', profile: null },
    netGuard: new NetGuard({ subnets, resolveTimeout: 500 }),
    settleMs: 0,
    serverOptions,
    env,
    confirm
  });
  control.registerIpc({
    handle: (channel, fn) => ipcHandlers.set(channel, fn),
    on: (channel, fn) => ipcListeners.set(channel, fn)
  });

  const tab = (options) => {
    const made = new FakeTab(options);
    tabs.set(made.id, made);
    return made;
  };
  const folder = path.join(userData, 'local-control');
  return {
    control, userData, folder, wins, win: wins[0], tab, tabs, sessions, asked, world, ipcHandlers, ipcListeners,
    checkedByShields,
    endpointFile: path.join(folder, 'endpoint.json'),
    endpoint: () => readEndpoint(userData),
    /** What the window does when the user clicks Share. */
    share: (made, tabId = made.id, win = wins[0]) => control.parts.share(win, { tabId, contentsId: made.id }),
    signIn: (key) => connect({ key, profile: userData }),
    async end() {
      control.shutdown();
      remove(userData);
    }
  };
}

/** A bare connection that says what it is told to. Collects the lines it gets. */
export function rawClient(endpoint) {
  const socket = net.connect(endpoint);
  const lines = [];
  const waiters = [];
  let ended = false;
  const wake = () => { for (const w of waiters.splice(0)) w(); };
  wire.readLines(socket, wire.MAX_LINE, (line) => { lines.push(JSON.parse(line)); wake(); }, () => {});
  socket.on('error', () => {});
  socket.on('close', () => { ended = true; wake(); });
  let read = 0;
  return {
    socket,
    lines,
    get ended() { return ended; },
    send: (message) => socket.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`),
    async next(ms = 5000) {
      const until = Date.now() + ms;
      while (lines.length <= read) {
        if (ended || Date.now() > until) return null;
        await Promise.race([new Promise(r => waiters.push(r)), pause(50)]);
      }
      return lines[read++];
    },
    async closed(ms = 5000) {
      const until = Date.now() + ms;
      while (!ended && Date.now() < until) await pause(20);
      return ended;
    },
    close: () => socket.destroy()
  };
}

export const canConnect = (endpoint) => new Promise((resolve) => {
  const socket = net.connect(endpoint);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
