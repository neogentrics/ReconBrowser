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
  // Not see-through: a page that sets no background gets its own, white or dark, and not the window behind it
  webPreferences.transparent = false;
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

/**
 * Whether a request for a new window is really a new tab: a website, with no window
 * size asked for. A sized window (a sign-in popup) stays a window, and so does a form
 * being sent, because a tab could not carry what it sends.
 */
function wantsTab({ url, disposition, features, postBody }) {
  if (!isWebLink(url) || postBody) return false;
  return disposition === 'foreground-tab' || disposition === 'background-tab' || (disposition === 'new-window' && !features);
}

/** A popup has no address bar, so its title always starts with the site it is showing. */
function nameTheSite(win) {
  if (!win.on) return;
  win.on('page-title-updated', (event, text) => {
    event.preventDefault();
    let host = '';
    try {
      host = new URL(win.webContents.getURL()).host;
    } catch {}
    win.setTitle(host ? `${host} — ${text}` : text);
  });
}

/**
 * For a tab or popup, and every window it goes on to open. `openInTab(url, background)`
 * answers false when there is no tab to open it beside, and it then stays a window.
 * `mayOpen(details, opener)` answers false for a tab or window nobody asked for.
 */
function controlPopups(contents, openInTab, mayOpen) {
  contents.setWindowOpenHandler((details) => {
    if (mayOpen && isWebLink(details.url) && !mayOpen(details, contents)) return { action: 'deny' };
    if (openInTab && wantsTab(details) && openInTab(details.url, details.disposition === 'background-tab')) {
      return { action: 'deny' };
    }
    return popupDecision(details, contents.getURL());
  });
  contents.on('did-create-window', (child, details) => {
    nameTheSite(child);
    // A window opened empty and sent on afterwards is judged when it is sent
    if (mayOpen && !isWebLink(details?.url)) {
      child.webContents.once('will-navigate', (event, url) => {
        if (!isWebLink(url) || mayOpen({ url }, contents)) return;
        event.preventDefault();
        setImmediate(() => child.close());
      });
    }
    controlPopups(child.webContents, openInTab, mayOpen);
  });
}

module.exports = { lockBrowserWindow, lockWebviewPreferences, popupDecision, wantsTab, controlPopups, isWebLink };
