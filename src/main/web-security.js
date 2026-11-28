'use strict';

/**
 * What tabs, popups and the browser window are allowed to do.
 * Has no Electron import, so it can be tested with plain objects.
 */

const schemeOf = (url) => {
  try {
    return new URL(url).protocol;
  } catch {
    return '';
  }
};

const isWebLink = (url) => ['http:', 'https:'].includes(schemeOf(url));

/** The browser window shows only itself. Web links clicked in it open in a tab. */
function lockBrowserWindow(contents, openInTab) {
  contents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (isWebLink(url)) openInTab(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isWebLink(url)) openInTab(url);
    return { action: 'deny' };
  });
}

const LOCKED_DOWN = {
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false
};

/** Applied as a <webview> is attached, whatever its attributes ask for. */
function lockWebviewPreferences(webPreferences) {
  Object.assign(webPreferences, LOCKED_DOWN);
  delete webPreferences.preload;
  delete webPreferences.preloadURL;
  return webPreferences;
}

/** Whether a tab or popup may open another window, and with what rights. */
function popupDecision({ url }, openerUrl) {
  const scheme = schemeOf(url);
  const allowed = isWebLink(url) || url === '' || url === 'about:blank' || scheme === 'blob:' ||
    (scheme === 'file:' && schemeOf(openerUrl) === 'file:');
  return allowed
    // Frames in a popup get the session preloads too. That does not give them Node.
    ? { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { ...LOCKED_DOWN, nodeIntegrationInSubFrames: true } } }
    : { action: 'deny' };
}

/** For a tab or popup, and every window it goes on to open. */
function controlPopups(contents) {
  contents.setWindowOpenHandler((details) => popupDecision(details, contents.getURL()));
  contents.on('did-create-window', (child) => controlPopups(child.webContents));
}

module.exports = { lockBrowserWindow, lockWebviewPreferences, popupDecision, controlPopups, isWebLink };
