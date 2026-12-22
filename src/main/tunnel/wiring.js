'use strict';
/**
 * Connects the tunnel (manager.js) to the rest of the browser: every session, the app's login event, the settings
 * page's messages, and the saved configuration. See manager.js for the rules.
 */
const fs = require('fs');
const path = require('path');
const { TunnelManager, findHelper } = require('./manager');
const sealed = require('./sealed');

// A proxy that does not exist, so a request made while the tunnel is down fails and is never sent anywhere
const BLOCKED_PROXY = 'blocked://proxy-unusable';
const MAX_CONFIG_BYTES = 64 * 1024;
const SAVED_FILE = 'private-tunnel.sealed';

/** Words for a person, from the first sentence of a message or an error. */
const plain = (err) => String(err && err.message ? err.message : err || 'Something went wrong.');

function registerTunnel({ app, ipcMain, dialog, session, electronWebContents, windows, containerManager, refreshWebRtc, getParentWindow }) {
  const known = new Set();
  const savedPath = path.join(app.getPath('userData'), SAVED_FILE);
  const hasSaved = () => fs.existsSync(savedPath);

  const allSessions = () => new Set([session.defaultSession, ...known, ...electronWebContents.getAllWebContents().map(c => c.session)]);
  app.on('session-created', ses => {
    known.add(ses);
    // A session made while the tunnel is on starts under its rule, not the browser's usual one
    if (manager.isActive()) applyTo(ses, manager.currentRule()).catch(() => {});
  });

  async function applyTo(ses, rule) {
    if (rule.kind === 'block') await ses.setProxy({ mode: 'fixed_servers', proxyRules: BLOCKED_PROXY });
    else if (rule.kind === 'proxy') await ses.setProxy({ mode: 'fixed_servers', proxyRules: rule.rules });
    else await ses.setProxy({ mode: 'system' });
    // Connections already open would keep using the way they were made
    await ses.closeAllConnections();
  }

  const manager = new TunnelManager({
    helperPath: findHelper(),
    applyRule: async (rule) => {
      await Promise.all([...allSessions()].map(ses => applyTo(ses, rule).catch(err => console.error('[Tunnel] session:', err.message))));
      // Back to normal: a container with its own proxy gets it again
      if (rule.kind === 'off') await containerManager.applyAllProxies();
      refreshWebRtc();
    }
  });
  // A container's own proxy gives way to the tunnel while it is on
  containerManager.proxyOverride = () => (manager.isActive() ? manager.currentRule() : null);
  containerManager.applyRuleToSession = applyTo;

  manager.on('status', status => windows.broadcast('tunnel-status', { ...status, hasSaved: hasSaved() }));
  manager.on('status', refreshWebRtc);

  app.on('login', (event, _contents, _request, authInfo, callback) => {
    const login = manager.proxyLogin(authInfo);
    if (!login) return;
    event.preventDefault();
    callback(login.user, login.password);
  });
  app.on('will-quit', () => manager.shutdown());
  process.on('exit', () => manager.shutdown());

  const state = () => ({ ...manager.status(), hasSaved: hasSaved() });
  ipcMain.handle('tunnel:status', () => state());

  ipcMain.handle('tunnel:read-file', async (event) => {
    const parent = getParentWindow ? getParentWindow(event.sender) : undefined;
    const chosen = await dialog.showOpenDialog(parent, {
      title: 'Choose a WireGuard configuration',
      properties: ['openFile'],
      filters: [{ name: 'WireGuard configuration', extensions: ['conf', 'txt'] }, { name: 'All files', extensions: ['*'] }]
    });
    if (chosen.canceled || !chosen.filePaths[0]) return { canceled: true };
    const file = chosen.filePaths[0];
    if (fs.statSync(file).size > MAX_CONFIG_BYTES) return { error: 'That file is too big to be a tunnel configuration.' };
    return { text: fs.readFileSync(file, 'utf8'), name: path.basename(file) };
  });

  ipcMain.handle('tunnel:connect', async (_event, request = {}) => {
    let text = typeof request.config === 'string' ? request.config : '';
    const passphrase = typeof request.passphrase === 'string' ? request.passphrase : '';
    try {
      if (!text.trim() && hasSaved()) text = sealed.open(fs.readFileSync(savedPath), passphrase);
      if (!text.trim()) return { ...state(), error: 'Paste a configuration, choose a file, or unlock the saved one.' };
      if (Buffer.byteLength(text) > MAX_CONFIG_BYTES) return { ...state(), error: 'That is too big to be a tunnel configuration.' };
      if (request.save) fs.writeFileSync(savedPath, sealed.seal(text, passphrase), { mode: 0o600 });
    } catch (err) {
      return { ...state(), error: plain(err) };
    }
    await manager.connect(text);
    text = '';
    return state();
  });

  ipcMain.handle('tunnel:disconnect', async () => { await manager.disconnect(); return state(); });
  ipcMain.handle('tunnel:forget', () => { try { fs.rmSync(savedPath, { force: true }); } catch {} return state(); });

  return manager;
}

module.exports = { registerTunnel, BLOCKED_PROXY };
