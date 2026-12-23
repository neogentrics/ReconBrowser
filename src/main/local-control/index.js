'use strict';

/**
 * Local control, shown in the app as Claude link: an optional, read-only local
 * interface for Claude and for the terminal. Off until the user turns it on.
 * Electron's parts are passed in, so it can be tested without Electron.
 */

const fs = require('node:fs');
const path = require('node:path');
const { LinkError, PROTOCOL, cleanLine } = require('../../cli/wire');
const { setupText, slug } = require('../../cli/setup');
const { LocalControlServer } = require('./server');
const { Connections } = require('./connections');
const { ActivityLog } = require('./activity-log');
const { NetGuard } = require('./net-guard');
const { SharedTabs } = require('./shared-tabs');
const { turnOnCheck, SAYS } = require('./confirm');

// No "persist:" in front, so this container lives in memory and is gone on quit
const CLAUDE_PARTITION = 'recon_local_control';

const SHARE_WARNING = 'They can read its text and take pictures of it until you stop sharing, close the tab, or it ' +
  'goes to another site. This page may show your account.\n\n' +
  'Recon Browser sends nothing itself, but what Claude reads goes to Claude, and Claude’s apps may keep copies.';

const whole = (n) => Number.isInteger(n) && n > 0;

/**
 * @param {object} o
 * @param {string} o.userData
 * @param {object} o.safe                   { available(), encrypt(string), decrypt(buffer) }
 * @param {(name: string) => object} o.fromPartition
 * @param {(id: number) => object} o.contentsFromId
 * @param {object} o.windows                the WindowManager
 * @param {(win, options) => Promise<{response: number}>} o.ask
 * @param {(win, o) => Promise<{ok: boolean, message?: string}>} [o.confirm]  asked before it is turned on
 * @param {(session) => void} o.protectSession
 * @param {(details, callback) => void} o.checkRequest  Shields' own request check
 * @param {{path: string, profile: string|null}} o.cli
 * @param {() => void} [o.onEnabledChange]
 */
function createLocalControl({
  userData, version = '0', platform = process.platform, safe, fromPartition, contentsFromId, windows, ask,
  protectSession, checkRequest, cli, env = process.env, onEnabledChange = () => {}, netGuard, serverOptions = {},
  settleMs = 500, confirm = turnOnCheck({ platform, ask })
}) {
  const folder = path.join(userData, 'local-control');
  const settingsFile = path.join(folder, 'settings.json');
  const connections = new Connections({ folder, safe });
  const log = new ActivityLog({ folder });
  const guard = netGuard || new NetGuard();
  const sessions = new Set();
  const watched = new Set();
  const onScreen = new Map(); // window -> the tab it shows
  let claude = null;
  let on = false;
  let error = null;
  let asking = false;
  let confirming = null; // stops the "is it you?" question while it is open
  let queue = Promise.resolve();
  let pushing = false;

  const readSetting = () => {
    try {
      return JSON.parse(fs.readFileSync(settingsFile, 'utf8')).enabled === true;
    } catch {
      return false; // off unless the file says otherwise
    }
  };

  const writeSetting = (enabled) => {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    fs.writeFileSync(settingsFile, `${JSON.stringify({ enabled })}\n`, { mode: 0o600 });
  };

  const windowByKey = (key) => windows.all().find(w => w.webContents.id === key) || null;
  const isClaudeSession = (ses) => Boolean(claude) && ses === claude;

  const shared = new SharedTabs({
    getContents: contentsFromId,
    isClaudeSession,
    guard,
    isOnScreen: (share) => {
      const win = windowByKey(share.windowKey);
      return Boolean(win) && onScreen.get(share.windowKey) === share.tabId && win.isVisible() && !win.isMinimized();
    },
    onChange: () => push()
  });

  async function api(method, params, connection) {
    if (method === 'status') {
      return {
        result: {
          app: 'Recon Browser', version, protocol: PROTOCOL, read_only: true,
          connection: connection.name, permissions: connections.find(connection.id)?.permissions || [],
          shared_tabs: shared.list().length
        }
      };
    }
    if (method === 'tabs.list') {
      const tabs = shared.list();
      return { result: { tabs }, size: tabs.length };
    }
    if (method === 'tab.read') return shared.read(params.tab, { offset: params.offset, limit: params.limit });
    if (method === 'tab.screenshot') return shared.screenshot(params.tab);
    throw new LinkError('unknown_method', 'Recon Browser doesn’t have that method.');
  }

  const server = new LocalControlServer({
    folder, version, platform, connections, log, api, onChange: () => push(), ...serverOptions
  });

  // ---------------------------------------------------------------- The window

  function installNote() {
    if (env.APPIMAGE) return 'This is the AppImage, which unpacks to a new folder each time it starts, so the commands below stop working after a restart. The AppImage isn’t supported yet.';
    if (env.PORTABLE_EXECUTABLE_DIR) return 'This is the portable copy, which unpacks to a new folder each time it starts, so the commands below stop working after a restart. The portable copy isn’t supported yet.';
    return null;
  }

  function state(windowKey) {
    return {
      enabled: on,
      error,
      asking: Boolean(confirming),
      check: platform === 'win32' ? 'windows' : 'dialog',
      connected: server.connected().map(c => c.name),
      tabs: shared.forWindow(windowKey),
      shared: shared.summary().map(({ windowKey: key, ...rest }) => ({ ...rest, here: key === windowKey })),
      // The list is only on screen while the link is on; off, the saved keys are not read
      connections: on ? connections.list() : [],
      keysKept: on && (connections.count || connections.unreadable) ? connections.persistent : true,
      installNote: installNote()
    };
  }

  // Several changes at once are sent as one
  function push() {
    if (pushing) return;
    pushing = true;
    setImmediate(() => {
      pushing = false;
      for (const win of windows.all()) win.webContents.send('local-control-changed', state(win.webContents.id));
    });
  }

  // ---------------------------------------------------------------- Sessions

  function watch(ses) {
    if (watched.has(ses)) return;
    watched.add(ses);
    ses.webRequest.onHeadersReceived((details, callback) => {
      const judged = guard.judgeResponse(ses, details);
      if (!isClaudeSession(ses)) {
        callback({});
        judged.catch(() => {});
        return;
      }
      // The Claude container never takes in an answer from a local address
      const stop = () => {
        callback({ cancel: true });
        sayPageRefused(details);
      };
      judged.then(where => (where === 'local' ? stop() : callback({})), stop);
    });
  }

  // A cancelled page raises no load error in the window, so the window is told
  function sayPageRefused({ resourceType, webContentsId, url }) {
    if (resourceType !== 'mainFrame') return;
    const host = contentsFromId(webContentsId)?.hostWebContents?.id;
    windowByKey(host)?.webContents.send('local-control-refused', { contentsId: webContentsId, url });
  }

  function unwatch() {
    for (const ses of watched) ses.webRequest.onHeadersReceived(null);
    watched.clear();
    guard.seen.clear();
  }

  /** The signed-out container, with local addresses refused before Shields looks. */
  function claudeSession() {
    if (claude) return claude;
    const ses = fromPartition(CLAUDE_PARTITION);
    claude = ses;
    protectSession(ses);
    // Replaces the listener protectSession set, and calls the same check after ours
    ses.webRequest.onBeforeRequest((details, callback) => {
      const stop = () => {
        callback({ cancel: true });
        sayPageRefused(details);
      };
      guard.requestRefusal(ses, details.url).then(
        (refusal) => (refusal ? stop() : checkRequest(details, callback)), stop);
    });
    return ses;
  }

  async function emptyClaudeContainer() {
    if (!claude) return;
    try {
      await claude.clearStorageData();
      await claude.clearCache();
      await claude.clearAuthCache?.();
    } catch (err) {
      console.error('[Claude link] Could not empty the Claude container:', err.message);
    }
  }

  // ---------------------------------------------------------------- On and off

  async function turnOn() {
    error = null;
    const ses = claudeSession();
    watch(ses);
    for (const other of sessions) watch(other);
    await server.start();
    on = true;
  }

  async function turnOff() {
    on = false;
    server.stopNow();
    shared.clear();
    unwatch();
    push(); // windows close their Claude tabs
    if (claude) {
      await new Promise(resolve => setTimeout(resolve, settleMs));
      await emptyClaudeContainer();
    }
  }

  /** Applied one at a time, in the order asked. */
  function change(enable) {
    queue = queue.then(async () => {
      if (enable === on) return;
      if (!enable) {
        writeSetting(false);
        error = null;
        await turnOff();
      } else {
        try {
          await emptyClaudeContainer();
          await turnOn();
          writeSetting(true);
        } catch (err) {
          await turnOff();
          writeSetting(false);
          error = `Claude link couldn’t start. ${err.message}`;
        }
      }
      onEnabledChange(on);
      push();
    }).catch((err) => console.error('[Claude link]', err));
    return queue;
  }

  /**
   * The only way to turn it on. The user is asked first, here in the main
   * process, and anything but a clear yes leaves it off. Turning it off asks nothing.
   */
  async function setEnabled(wanted, win) {
    if (wanted !== true) {
      confirming?.abort(); // a question still open no longer counts
      return change(false);
    }
    if (on || confirming) return;
    const mine = new AbortController();
    confirming = mine;
    error = null;
    push();
    let verdict;
    try {
      verdict = await confirm(win, { signal: mine.signal });
    } catch (err) {
      console.error('[Claude link]', err.message);
      verdict = { ok: false, message: SAYS.unavailable };
    } finally {
      confirming = null;
    }
    // Stopped, or the window that asked has closed
    if (mine.signal.aborted || win?.isDestroyed?.()) return push();
    if (verdict?.ok !== true) {
      error = verdict?.message || null;
      return push();
    }
    return change(true);
  }

  /** At launch. When off, nothing is created and nothing listens. */
  async function start() {
    if (!readSetting()) {
      server.cleanup();
      return false;
    }
    try {
      await turnOn();
    } catch (err) {
      await turnOff();
      error = `Claude link couldn’t start. ${err.message}`;
      console.error('[Claude link]', err.message);
    }
    return on;
  }

  /** While quitting: the socket and its file are gone when this returns. */
  function shutdown() {
    confirming?.abort();
    on = false;
    server.stopNow();
  }

  // ---------------------------------------------------------------- What the user does

  async function share(win, { tabId, contentsId } = {}) {
    if (!on) return { ok: false, message: 'Claude link is off.' };
    if (!whole(tabId) || !whole(contentsId)) return { ok: false, message: 'That tab can’t be shared yet. Wait for it to load.' };
    if (!connections.count) return { ok: false, message: 'Add a connection first, in Settings → Claude link.' };
    const key = win.webContents.id;
    const existing = shared.find(key, tabId);
    if (existing && shared.stateOf(existing) === 'shared') return { ok: true };
    if (asking) return { ok: false, message: 'Answer the question already on screen first.' };
    asking = true;
    try {
      const checked = await shared.checkShareable(key, contentsId);
      if (!checked.claude) {
        const { response } = await ask(win, {
          type: 'warning',
          title: 'Claude link',
          message: 'Share this tab with connected programs?',
          detail: `${checked.origin}\n\n${SHARE_WARNING}`,
          buttons: ['Share Tab', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          noLink: true
        });
        if (response !== 0) return { ok: false, cancelled: true };
        if (!on) return { ok: false, message: 'Claude link is off.' };
      }
      await shared.add(key, tabId, contentsId, { site: checked.origin });
      log.add({ connection: 'you', action: 'shared a tab', target: checked.origin || 'Claude container', result: 'done' });
      return { ok: true };
    } catch (err) {
      if (err instanceof LinkError) return { ok: false, message: err.message };
      throw err;
    } finally {
      asking = false;
    }
  }

  function unshare(win, tabId) {
    const found = shared.find(win.webContents.id, tabId);
    if (!found) return false;
    const site = found.origin || 'Claude container';
    shared.remove(win.webContents.id, tabId);
    log.add({ connection: 'you', action: 'stopped sharing a tab', target: site, result: 'done' });
    return true;
  }

  function stopAll() {
    shared.clear();
    server.dropAll();
    log.add({ connection: 'you', action: 'stopped all sharing', result: 'done' });
    push();
  }

  function addConnection(name) {
    if (!on) throw new LinkError('not_enabled', 'Turn Claude link on first.');
    const made = connections.add(name);
    log.add({ connection: 'you', action: 'added a connection', target: cleanLine(made.name, 60), result: 'done' });
    push();
    return {
      id: made.id,
      name: made.name,
      key: made.key, // shown once, never again
      keysKept: connections.persistent,
      setup: setupText({ cliPath: cli.path, profile: cli.profile, name: slug(made.name), platform })
    };
  }

  function revoke(id) {
    const item = connections.find(id);
    if (!item || !connections.revoke(id)) return false;
    server.drop(id);
    // With no connection left, nothing should stay shared for the next one
    if (!connections.count) shared.clear();
    log.add({ connection: 'you', action: 'revoked a connection', target: item.name, result: 'done' });
    push();
    return true;
  }

  // ---------------------------------------------------------------- Wiring

  function registerIpc(ipc) {
    // Only the browser window itself, never a tab
    const own = (event) => {
      const win = windows.all().find(w => w.webContents === event.sender);
      if (!win) throw new Error('Not a browser window');
      return win;
    };
    const handle = (channel, work) => ipc.handle(channel, (event, ...args) => work(own(event), ...args));
    const listen = (channel, work) => ipc.on(channel, (event, args) => {
      let win;
      try { win = own(event); } catch { return; }
      work(win.webContents.id, args || {});
    });

    handle('local-control:get', (win) => state(win.webContents.id));
    handle('local-control:set-enabled', async (win, enabled) => {
      await setEnabled(enabled === true, win);
      return state(win.webContents.id);
    });
    handle('local-control:add-connection', (_win, name) => {
      try {
        return { ok: true, ...addConnection(name) };
      } catch (err) {
        return { ok: false, message: err.message };
      }
    });
    handle('local-control:revoke', (_win, id) => revoke(id));
    handle('local-control:share', (win, request) => share(win, request));
    handle('local-control:unshare', (win, tabId) => unshare(win, tabId));
    handle('local-control:stop-all', () => stopAll());
    handle('local-control:activity', () => log.list(200));
    handle('local-control:clear-activity', () => log.clear());

    listen('local-control:active-tab', (key, { tabId }) => onScreen.set(key, tabId));
    listen('local-control:tab-closed', (key, { tabId }) => shared.remove(key, tabId));
    listen('local-control:tab-asleep', (key, { tabId }) => shared.sleep(key, tabId));
    listen('local-control:tab-awake', (key, { tabId, contentsId }) => shared.wake(key, tabId, contentsId));
    // A new tab in the Claude container is visible without asking: it is signed in to nothing
    listen('local-control:claude-tab', async (key, { tabId, contentsId }) => {
      if (!on || !whole(tabId) || !whole(contentsId)) return;
      try {
        if (shared.tabOf(key, contentsId).claude) await shared.add(key, tabId, contentsId);
      } catch (err) {
        console.error('[Claude link] Could not add a Claude tab:', err.message);
      }
    });
  }

  return {
    get enabled() { return on; },
    get error() { return error; },
    start,
    shutdown,
    setEnabled,
    registerIpc,
    isClaudeSession,
    addSession(ses) {
      sessions.add(ses);
      if (on) watch(ses);
    },
    forget: (contentsId) => guard.forget(contentsId),
    windowOpened(win) {
      const key = win.webContents.id;
      win.once('closed', () => {
        onScreen.delete(key);
        shared.removeWindow(key);
      });
    },
    // for tests
    parts: { server, shared, connections, log, guard, api, state, share, unshare, stopAll, addConnection, revoke }
  };
}

module.exports = { createLocalControl, CLAUDE_PARTITION };
