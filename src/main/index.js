const { app, BrowserWindow, session, ipcMain, Menu, shell, clipboard, dialog, safeStorage, protocol, webContents: electronWebContents } = require('electron');

// One process per profile. A second launch hands off to the running process, which
// opens a new window. This must stay above every manager: a second process must not
// touch the profile (two processes overwrite each other's data files and settings).
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

// A portable copy on a computer the browser doesn't support says so and closes, having written nothing.
// An installed copy is never stopped here.
const { refusePortable } = require('./core/system-check/system-check');
if (refusePortable({ app, dialog, name: 'Recon Browser' })) return;

const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { Updater } = require('./core/updater/updater'); // the shared updater (recon-core)
const { createWhatsNew } = require('./whats-new');
const { createDefaultBrowser } = require('./default-browser');
const { createClickGuard } = require('./click-guard');
const { LICENCES, lockTag, bundledNoticeFiles } = require('./licences');
const { vaultProtection } = require('./vault-protection');
const { Versions, updatesFor } = require('./versions');
const { PasswordVault, withoutPasswords } = require('./vault');
const { HistoryManager } = require('./history');
const { SessionStore } = require('./session');
const { CloseGuard } = require('./close-guard');
const { DownloadManager } = require('./downloads');
const { SyncManager } = require('./sync');
const { ArchiveManager, tabToArchive } = require('./archive');
const { ShieldsManager } = require('./shields2');
const { FilterSubscriptions } = require('./filter-subscriptions');
const { CompanionRailManager } = require('./companion-rail');
const { AudioGrabberManager } = require('./audio-grabber');
const { ContainerManager } = require('./containers');
const { IPFSManager } = require('./ipfs');
const { GeminiManager, plainGeminiError } = require('./gemini');
const { MigrationManager } = require('./migration');
const { SpotlightManager } = require('./spotlight');
const { WorkspaceManager } = require('./workspaces');
const ipfsManager = new IPFSManager();
const geminiManager = new GeminiManager();
const migrationManager = new MigrationManager();
const spotlightManager = new SpotlightManager();
const workspaceManager = new WorkspaceManager();
const { exportBookmarksToHtml, parseBookmarksHtml, exportVaultToCsv, parseVaultCsv } = require('./importer-exporter');
const { AppLink, LinkError, sharedFolder, toPlainWords } = require('./app-link');
const { ReceivedDocs, readSent } = require('./received-docs');
const { nextZoom } = require('../renderer/page-tools.js');
const receivedDocs = new ReceivedDocs();
const { recordInstalled } = require('./installed-file');
const { buildClipDocument, htmlToCleanMarkdown, safeDocumentName } = require('./clip-builder');
const { WindowManager, cascadeBounds } = require('./window-manager');
const { createShieldsGuard, createPageHeadings, parseFilterList, isPaused, hostOf } = require('./shields-guard');
const { DnsSettings, resolverConfig, unreachableMessage, labelOf, CHOICES, checkChoice, checkReport } = require('./doh');
const { createPrivacy } = require('./privacy');
const { createLocalControl } = require('./local-control');
const { defaultProfile } = require('../cli/client');
const { readerPictures } = require('./reader-pictures');
const { lockBrowserWindow, lockWebviewPreferences, controlPopups } = require('./web-security');
const { tabOfWindow, geminiRefusal, previewAllowed, fetchAsTab } = require('./tab-route');
const { launchTargets } = require('./launch-targets');
const { showContextMenu, offerTextMenu } = require('./context-menus');
const { createLookalike, loadTopSites } = require('./lookalike');
const { BadSites } = require('./bad-sites');
const { SCHEME, WINDOW_PAGE, BLANK_PAGE, SCHEME_PRIVILEGES, isAppAddress, clipFile, pageHandler, guardAppPages } = require('./app-pages');
const { moveWindowStorage, electronStorage } = require('./storage-move');
const { createMyDetails } = require('./my-details');
const { TabMoves, mayLeave } = require('./tab-move');
const { themeMenuItems } = require('./theme-menu');
// The shared theme list. The Themes menu and the window's picker are built from it.
const THEMES = require('../renderer/shared/theme/themes.json');
const LOOKS = require('../renderer/shared/theme/looks.json');
const FONTS = require('../renderer/shared/theme/fonts.json');

// The browser's own pages have their own address type. This must come before 'ready'.
protocol.registerSchemesAsPrivileged([SCHEME_PRIVILEGES]);

const { cleanUserAgent, followHost } = require('./user-agent');

// The default for every session, so it reaches all tab partitions, popups and
// workers. It has to be set before the first session is created.
app.userAgentFallback = cleanUserAgent(app.userAgentFallback);

const windows = new WindowManager();
// What's new after an update. Made here, before anything writes into the profile.
const whatsNew = createWhatsNew({ userData: app.getPath('userData'), appRoot: path.join(__dirname, '..', '..'), version: app.getVersion() });
let blockedCount = 0;
let shieldsEnabled = true;
const pausedHosts = new Set();
let updater = null;
const vault = new PasswordVault();
const historyManager = new HistoryManager({
  internalDirs: [path.join(__dirname, '../renderer'), app.getPath('userData')]
});
// The tabs to reopen next time, kept only while History keeps what is visited
const sessionStore = new SessionStore({
  file: path.join(app.getPath('userData'), 'recon_session.json'),
  allowed: () => historyManager.keepsBetweenRuns(),
  address: (url) => historyManager.keptAddress(url)
});
const syncManager = new SyncManager();
const archiveManager = new ArchiveManager();
const shieldsManager = new ShieldsManager();
// Downloaded filter lists. Off until the user turns one on.
const filterLists = new FilterSubscriptions({
  dir: app.getPath('userData'),
  fetch: (address, options) => require('electron').net.fetch(address, options) // usable after 'ready'
});
const companionRailManager = new CompanionRailManager();
const audioGrabberManager = new AudioGrabberManager();
let detectAudio = true; // the "Auto-Sniff Media Streams" setting, sent by the window
const containerManager = new ContainerManager();
spotlightManager.setManagers({ historyManager, archiveManager });

// The window a renderer request came from, for parenting its dialogs
const dialogParent = (event) => windows.windowFor(event.sender) || windows.active();

// Look-alike addresses and known bad sites. Both are checked here, on this computer.
const safetyFile = (name) => path.join(__dirname, '../../config/safety', name);
let wellKnownSites = [];
try {
  wellKnownSites = loadTopSites(safetyFile('top-sites.txt'));
} catch (err) {
  console.warn('[Recon Protection] Could not load the list of well-known sites:', err.message);
}
const lookalike = createLookalike(wellKnownSites);
const badSites = new BadSites({
  dir: app.getPath('userData'),
  bundled: [safetyFile('bad-sites-recon.txt'), safetyFile('bad-sites-cert-pl.txt')],
  wellKnown: new Set(wellKnownSites),
  fetch: (address, options) => require('electron').net.fetch(address, options) // usable after 'ready'
});

// Load tracking domains blocklist
const filterPath = path.join(__dirname, '../../config/filters/default-trackers.txt');
let trackerRules;

try {
  trackerRules = parseFilterList(fs.readFileSync(filterPath, 'utf-8'));
  console.log(`[Recon Shields] Loaded ${trackerRules.length} tracking rules.`);
} catch (e) {
  console.warn('[Recon Shields] Could not load blocklist from disk, using default fallbacks.');
  trackerRules = parseFilterList('google-analytics.com\ndoubleclick.net\ncriteo.com\nfacebook.net');
}

// Tracking-parameter, WebRTC and anti-fingerprinting protections
const privacy = createPrivacy({ isShieldsEnabled: () => shieldsEnabled, pausedHosts });
const fingerprintPreload = path.join(__dirname, '../preload/fingerprint.js');
const typedTextPreload = path.join(__dirname, '../preload/typed-text.js');
const clickIntentPreload = path.join(__dirname, '../preload/click-intent.js');

// Tabs and moves a click did not ask for (#128). It follows the Shields switch and a paused site.
const clickGuard = createClickGuard({
  file: path.join(app.getPath('userData'), 'recon_click_guard.json'),
  shieldsOn: () => shieldsEnabled,
  isPaused: (host) => isPaused(pausedHosts, [host]),
  isListed: (address, from) => {
    const url = new URL(address);
    const host = url.hostname.toLowerCase();
    return trackerRules.some(r => (host === r.domain || host.endsWith('.' + r.domain)) && url.pathname.startsWith(r.path)) ||
      shieldsManager.isDomainBlocked(host) ||
      filterLists.engine.blocks({ url, resourceType: 'popup', pageHost: hostOf(from) });
  }
});
ipcMain.on('click:note', (event, told) => {
  clickGuard.note(event.sender.id, told || {});
  event.returnValue = true;
});
ipcMain.handle('click:get', () => clickGuard.state());
ipcMain.handle('click:save', (_event, { on }) => { clickGuard.setOn(on); return clickGuard.state(); });
ipcMain.handle('click:remove', (_event, { site }) => { clickGuard.remove(site); return clickGuard.state(); });
// The site is read from the tab itself, not taken from the message
ipcMain.handle('click:allow', (_event, { contentsId }) => {
  const contents = electronWebContents.fromId(contentsId);
  if (contents && !contents.isDestroyed()) clickGuard.allow(contents.getURL());
  return clickGuard.state();
});
const protectedSessions = new WeakSet();

function protectSession(ses) {
  shieldsGuard.attach(ses);
  localControl.addSession(ses);
  if (!protectedSessions.has(ses)) {
    protectedSessions.add(ses);
    // Each session serves the app's own pages itself. Only the window's gets all of them.
    const forWindow = ses === session.defaultSession;
    ses.protocol.handle(SCHEME, pageHandler({ forWindow, clips: forWindow ? audioGrabberManager : null, received: receivedDocs }));
    ses.registerPreloadScript({ type: 'frame', filePath: fingerprintPreload });
    ses.registerPreloadScript({ type: 'frame', filePath: typedTextPreload });
    ses.registerPreloadScript({ type: 'frame', filePath: clickIntentPreload });
  }
}

/** File > Open File...: each file chosen opens in a tab of its own. */
async function openFiles(win) {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Open File',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Pages, documents, pictures, sound and video', extensions: ['html', 'htm', 'pdf', 'txt', 'md', 'json', 'csv', 'tsv', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'mp3', 'm4a', 'wav', 'ogg', 'flac', 'opus', 'mp4', 'webm'] },
      { name: 'All files', extensions: ['*'] }
    ]
  });
  if (!picked.canceled) windows.send(win, 'menu-open-files', picked.filePaths.map(file => pathToFileURL(file).href));
}

// The browser's own pages are never altered, only tabs and the popups they open
const isBrowserUi = (contents) => windows.all().some(w => w.webContents === contents);

ipcMain.on('themes:list', (event) => {
  event.returnValue = THEMES;
});

ipcMain.on('themes:lists', (event) => {
  event.returnValue = { looks: LOOKS, fonts: FONTS };
});

// Fonts a person adds (recon-theme 0.7.0): plain files in <data folder>/fonts. The folder side checks every name and file again,
// and only the browser's own window may ask.
let fontFolder = null;
const addedFonts = async () => {
  if (!fontFolder) {
    const { createFolderStorage } = await import(pathToFileURL(path.join(__dirname, '../renderer/shared/theme/fonts-folder.mjs')).href);
    fontFolder = createFolderStorage(path.join(app.getPath('userData'), 'fonts'));
  }
  return fontFolder;
};
const fontsFor = (event, use) => {
  if (!isBrowserUi(event.sender)) throw new Error('Fonts can only be changed from the browser window.');
  return addedFonts().then(use);
};
ipcMain.handle('fonts:list', (event) => fontsFor(event, (fonts) => fonts.list()));
ipcMain.handle('fonts:read', (event, id) => fontsFor(event, (fonts) => fonts.read(id)));
ipcMain.handle('fonts:write', (event, meta, bytes) => fontsFor(event, (fonts) => fonts.write(meta, new Uint8Array(bytes))));
ipcMain.handle('fonts:remove', (event, id) => fontsFor(event, (fonts) => fonts.remove(id)));

ipcMain.on('privacy:page-config', (event) => {
  const frame = event.senderFrame;
  event.returnValue = !frame || isBrowserUi(event.sender)
    ? { fingerprint: false }
    : privacy.fingerprintConfig(frame.url, frame.top?.url);
});

function applyWebRtcPolicy(contents, url = contents.getURL()) {
  if (contents.isDestroyed()) return;
  // In the Claude container WebRTC may not go around the proxy, whatever the Shields switch says
  // A container with a proxy is held to the same rule: WebRTC would otherwise show this computer's own address
  if (localControl.isClaudeSession(contents.session) || containerManager.hasProxy(contents.session)) contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  else contents.setWebRTCIPHandlingPolicy(privacy.webrtcPolicy(url));
}
const refreshWebRtcPolicy = () => electronWebContents.getAllWebContents().forEach(c => applyWebRtcPolicy(c));

ipcMain.on('set-privacy-options', (_event, options) => {
  privacy.setOptions(options);
  refreshWebRtcPolicy();
});

// Popups do not inherit the frame setting below, so they are given it as they open
function coverPopupFrames(contents) {
  contents.setWindowOpenHandler(() => ({
    action: 'allow',
    overrideBrowserWindowOptions: { webPreferences: { nodeIntegrationInSubFrames: true } }
  }));
  contents.on('did-create-window', (child) => coverPopupFrames(child.webContents));
}

// Where each tab is going, for Shields: a tab's address changes a moment late
const pageHeadings = createPageHeadings();

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') coverPopupFrames(contents);
  pageHeadings.watch(contents);
  guardAppPages(contents);
  // The text boxes of the browser's own windows (#127)
  if (contents.getType() === 'window') offerTextMenu({ Menu, contents, windowOf: c => BrowserWindow.fromWebContents(c) });
  const { id } = contents;
  contents.once('destroyed', () => localControl.forget(id));
  contents.once('destroyed', () => closeGuard.forget(id));
  contents.on('did-navigate', () => closeGuard.forget(id));
  applyWebRtcPolicy(contents, '');
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) applyWebRtcPolicy(contents, details.url);
  });
  // Google's sign-in wants a browser that names itself, so its host gets the app token
  if (contents.getType() === 'webview' || contents.getType() === 'window') {
    followHost(contents, { cleanAgent: app.userAgentFallback, version: app.getVersion() });
  }
  // Lets the preload reach frames inside a page too. It does not give pages Node.
  contents.on('will-attach-webview', (_e, webPreferences) => {
    webPreferences.nodeIntegrationInSubFrames = true;
  });
});

// Network request interception (Recon Shields 2.0 & Live Inspector). Tabs use their
// own session partitions, so it is attached to every session, not just the default one.
const shieldsGuard = createShieldsGuard({
  rules: trackerRules,
  isDomainBlocked: (host) => shieldsManager.isDomainBlocked(host),
  isListed: (request) => filterLists.engine.blocks(request),
  isEnabled: () => shieldsEnabled,
  pausedHosts,
  pageUrlOf: (id) => {
    const contents = electronWebContents.fromId(id);
    return contents && !contents.isDestroyed() ? contents.getURL() : '';
  },
  headingOf: (id) => pageHeadings.of(id),
  cleanNavigation: (details) => privacy.cleanNavigation(details),
  log: (id, entry) => shieldsManager.logRequest(id, entry),
  onBlocked: (details, host) => {
    blockedCount++;
    sendToRequestWindow(details, 'shield-blocked-update', {
      count: blockedCount, blockedUrl: host, webContentsId: details.webContentsId
    });
  },
  onMedia: (details) => {
    // Only what a tab loads. The window's own preview players ask for the same
    // addresses, and counting those redrew the list, and its players, without end.
    const contents = details.webContentsId ? electronWebContents.fromId(details.webContentsId) : null;
    if (!detectAudio || !contents || contents.isDestroyed() || contents.getType() !== 'webview') return;
    const added = audioGrabberManager.recordDetectedMedia(details.webContentsId, { url: details.url, title: contents.getTitle() });
    if (added) sendToRequestWindow(details, 'media-detected-update', { url: details.url });
  },
  knownBad: (host) => badSites.match(host),
  onKnownBad: (details, host, listed) => {
    if (details.resourceType !== 'mainFrame') {
      blockedCount++;
      sendToRequestWindow(details, 'shield-blocked-update', {
        count: blockedCount, blockedUrl: host, webContentsId: details.webContentsId
      });
      return;
    }
    warnOfBadSite(details, host, listed);
  }
});

/**
 * A page was stopped. A tab shows the warning over itself. A popup is its own
 * window with no room for one, so it is closed and the window that is open says so.
 */
function warnOfBadSite(details, host, listed) {
  const contents = details.webContentsId ? electronWebContents.fromId(details.webContentsId) : null;
  const popup = contents && contents.getType() !== 'webview' && !isBrowserUi(contents)
    ? BrowserWindow.fromWebContents(contents)
    : null;
  windows.send(windows.windowFor(contents), 'bad-site-blocked', {
    contentsId: popup ? null : details.webContentsId, popup: Boolean(popup), url: details.url, host, listed
  });
  if (popup) setImmediate(() => { if (!popup.isDestroyed()) popup.close(); });
}
app.on('session-created', protectSession);

const downloads = new DownloadManager({
  dir: app.getPath('userData'),
  systemFolder: () => app.getPath('downloads'),
  changed: () => windows.broadcast('downloads-changed'),
  unsafe: (host) => Boolean(badSites.match(host)),
  remembers: () => historyManager.getSettings().enabled && !historyManager.clearsOnExit(),
  shell
});
app.on('session-created', (ses) => downloads.attach(ses));
const { registerVoices } = require('./voice-service');
// Read Aloud with the natural voices. RECON_FAKE_TTS: tests download nothing and hear a tone.
registerVoices({
  ipcMain, dialog, BrowserWindow, shell,
  net: require('electron').net, utilityProcess: require('electron').utilityProcess, app,
  appRoot: path.join(__dirname, '..', '..'),
  broadcast: (channel, ...args) => windows.broadcast(channel, ...args),
  fake: process.env.RECON_FAKE_TTS === '1'
});
ipcMain.handle('downloads:list', () => downloads.list());
ipcMain.handle('downloads:act', (_event, { action, id }) => downloads.act(String(action), String(id || '')));
ipcMain.handle('downloads:get-settings', () => downloads.getSettings());
ipcMain.handle('downloads:set-settings', (_event, patch = {}) => {
  // A folder is chosen in the system's own dialog. The page can only put it back to the usual one.
  const { ask, alwaysShowButton, folder } = patch;
  return downloads.setSettings({ ask, alwaysShowButton, ...(folder === null ? { folder } : {}) });
});
ipcMain.handle('downloads:choose-folder', async (event) => {
  const picked = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
    title: 'Choose where downloads are saved', defaultPath: downloads.folder(), properties: ['openDirectory', 'createDirectory']
  });
  return picked.canceled || !picked.filePaths[0] ? downloads.getSettings() : downloads.setSettings({ folder: picked.filePaths[0] });
});

// Claude link: the optional read-only local interface. Off until turned on in Settings.
const localControl = createLocalControl({
  userData: app.getPath('userData'),
  version: app.getVersion(),
  safe: {
    available: () => isSecureStorage(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data)
  },
  fromPartition: (name) => session.fromPartition(name),
  contentsFromId: (id) => electronWebContents.fromId(id),
  windows,
  ask: (win, options) => dialog.showMessageBox(win, options),
  protectSession: (ses) => protectSession(ses),
  checkRequest: shieldsGuard.handle,
  cli: {
    // Outside app.asar in a packaged app, so an ordinary Node.js can run it
    path: app.isPackaged
      ? path.join(process.resourcesPath, 'cli', 'reconbrowser.js')
      : path.join(__dirname, '../cli/reconbrowser.js'),
    profile: app.getPath('userData') === defaultProfile({ home: app.getPath('home') }) ? null : app.getPath('userData')
  },
  onEnabledChange: () => buildMenu()
});
localControl.registerIpc(ipcMain);

const themeMenu = () => themeMenuItems(THEMES, (id, win) => windows.send(win, 'menu-set-theme', id));

function buildMenu() {
  const isMac = process.platform === 'darwin';
  // For the showing page only: a pop-up window has no toolbar to do these with
  const toBrowser = (channel) => windows.onPage(channel, () => {});
  const zoomItem = (label, accelerator, channel, direction, shown = true) => ({
    label, accelerator, visible: shown,
    click: windows.onPage(channel, (popup) => popup.webContents.setZoomFactor(nextZoom(popup.webContents.getZoomFactor(), direction)))
  });
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Window',
          accelerator: 'CmdOrCtrl+N',
          click: () => openWindow()
        },
        {
          label: 'New Tab',
          accelerator: 'CmdOrCtrl+T',
          click: (_item, win) => windows.send(win, 'menu-new-tab')
        },
        {
          label: 'New Ephemeral Tab (Burn on Close)',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: (_item, win) => windows.send(win, 'menu-new-ephemeral-tab')
        },
        {
          label: 'New Container Tab...',
          accelerator: 'CmdOrCtrl+Alt+T',
          click: (_item, win) => windows.send(win, 'menu-new-container-tab')
        },
        {
          label: 'Open File...',
          accelerator: 'CmdOrCtrl+O',
          click: (_item, win) => openFiles(win)
        },
        ...(localControl.enabled ? [
          { type: 'separator' },
          { label: 'New Claude Tab (signed out)', click: (_item, win) => windows.send(win, 'menu-new-claude-tab') },
          { label: 'Share This Tab with Claude Link...', click: (_item, win) => windows.send(win, 'menu-share-tab') }
        ] : []),
        { type: 'separator' },
        {
          label: 'Browsing History',
          accelerator: 'CmdOrCtrl+H',
          click: (_item, win) => windows.send(win, 'menu-open-history')
        },
        {
          label: 'Downloads',
          accelerator: 'CmdOrCtrl+J',
          click: (_item, win) => windows.send(win, 'menu-open-downloads')
        },
        {
          label: 'Print…',
          accelerator: 'CmdOrCtrl+P',
          click: windows.onPage('menu-print', (popup) => popup.webContents.print())
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: windows.onPage('menu-close-tab', (popup) => popup.close())
        },
        { type: 'separator' },
        { role: 'close', label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W' },
        ...(isMac ? [] : [{ role: 'quit' }])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find in Page…', accelerator: 'CmdOrCtrl+F', click: toBrowser('menu-find') },
        { label: 'Find Next', accelerator: 'CmdOrCtrl+G', click: toBrowser('menu-find-next') },
        { label: 'Find Next', accelerator: 'F3', visible: false, click: toBrowser('menu-find-next') },
        { label: 'Find Previous', accelerator: 'Shift+F3', click: toBrowser('menu-find-previous') },
        { type: 'separator' },
        {
          label: 'Recon Spotlight...',
          accelerator: 'CmdOrCtrl+K',
          click: (_item, win) => windows.send(win, 'menu-open-spotlight')
        },
        {
          label: 'Send Research Clip...',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: (_item, win) => windows.send(win, 'menu-open-clip')
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: windows.onPage('menu-reload', (popup) => popup.webContents.reload())
        },
        {
          label: 'Force Reload',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: windows.onPage('menu-reload', (popup) => popup.webContents.reloadIgnoringCache())
        },
        { type: 'separator' },
        zoomItem('Zoom In', 'CmdOrCtrl+Plus', 'menu-zoom-in', 1),
        zoomItem('Zoom In', 'CmdOrCtrl+=', 'menu-zoom-in', 1, false),
        zoomItem('Zoom In', 'CmdOrCtrl+numadd', 'menu-zoom-in', 1, false),
        zoomItem('Zoom Out', 'CmdOrCtrl+-', 'menu-zoom-out', -1),
        zoomItem('Zoom Out', 'CmdOrCtrl+numsub', 'menu-zoom-out', -1, false),
        zoomItem('Actual Size', 'CmdOrCtrl+0', 'menu-zoom-reset', 0),
        zoomItem('Actual Size', 'CmdOrCtrl+num0', 'menu-zoom-reset', 0, false),
        { type: 'separator' },
        { label: 'Address Bar', accelerator: 'CmdOrCtrl+L', click: toBrowser('menu-address-bar') },
        { label: 'Bookmark This Page', accelerator: 'CmdOrCtrl+D', click: toBrowser('menu-bookmark-page') },
        { label: 'Bookmarks', accelerator: 'CmdOrCtrl+B', click: toBrowser('menu-toggle-bookmarks') },
        { label: 'Bookmarks Bar', accelerator: 'CmdOrCtrl+Shift+B', click: toBrowser('menu-toggle-bookmarks-bar') },
        { label: 'Password Vault', accelerator: 'CmdOrCtrl+Shift+L', click: toBrowser('menu-toggle-vault') },
        { type: 'separator' },
        {
          label: 'Toggle Reader View',
          accelerator: 'CmdOrCtrl+Alt+R',
          click: (_item, win) => windows.send(win, 'menu-toggle-reader')
        },
        {
          label: 'Read Aloud (Play / Pause)',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: (_item, win) => windows.send(win, 'menu-read-aloud')
        },
        {
          label: 'Stop Reading Aloud',
          accelerator: 'CmdOrCtrl+Shift+X',
          click: (_item, win) => windows.send(win, 'menu-stop-reading')
        },
        { type: 'separator' },
        { label: 'Themes', submenu: themeMenu() },
        {
          label: 'Theme Finishes & Aspects',
          submenu: [
            { label: 'Solid (Matte)', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'solid') },
            { label: 'Metallic (Brushed Sheen)', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'metallic') },
            { label: 'Glass (Frosted Acrylic)', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'glass') },
            { label: 'Crystal (Cut & Bright)', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'crystal') },
            { label: 'Neon Glow', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'neon') },
            { label: 'Matte', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'matte') },
            { label: 'Retro CRT', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'retro') },
            { label: 'Holographic', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'holographic') },
            { label: 'Carbon', click: (_item, win) => windows.send(win, 'menu-set-aspect', 'carbon') }
          ]
        },
        {
          label: 'Settings...',
          accelerator: 'CmdOrCtrl+,',
          click: (_item, win) => windows.send(win, 'menu-open-settings')
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Tabs',
      submenu: [
        {
          label: 'New Ephemeral Tab (Burn on Close)',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: (_item, win) => windows.send(win, 'menu-new-ephemeral-tab')
        },
        {
          label: 'New Container Tab...',
          accelerator: 'CmdOrCtrl+Alt+T',
          click: (_item, win) => windows.send(win, 'menu-new-container-tab')
        },
        {
          label: 'Downloads (Ctrl+J)',
          click: (_item, win) => windows.send(win, 'menu-open-downloads')
        },
        { type: 'separator' },
        {
          label: 'Next Tab',
          accelerator: 'Ctrl+Tab',
          click: (_item, win) => windows.send(win, 'menu-next-tab')
        },
        {
          label: 'Previous Tab',
          accelerator: 'Ctrl+Shift+Tab',
          click: (_item, win) => windows.send(win, 'menu-prev-tab')
        }
      ]
    },
    {
      label: 'Studio',
      submenu: [
        {
          label: 'Toggle Author Desk Companion Rail',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: (_item, win) => windows.send(win, 'companion-toggle-rail')
        },
        {
          label: 'Append Highlighted Text to Companion Rail',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: (_item, win) => windows.send(win, 'companion-append-active-selection')
        },
        { type: 'separator' },
        {
          label: 'Open Audio Grabber (RT Audio Studio)...',
          accelerator: 'CmdOrCtrl+Shift+G',
          click: (_item, win) => windows.send(win, 'audio-grabber-open')
        },
        {
          label: 'Save Active Page to Offline Archive',
          accelerator: 'CmdOrCtrl+S',
          click: (_item, win) => windows.send(win, 'archive-active-page')
        }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Help Center',
          accelerator: 'F1',
          click: () => shell.openExternal('https://recontowers.com')
        },
        {
          label: 'Recon Apps Store',
          click: () => shell.openExternal('https://recontowers.com/apps/')
        },
        {
          label: 'Keyboard Shortcuts',
          accelerator: 'CmdOrCtrl+/',
          click: (_item, win) => windows.send(win, 'menu-shortcuts')
        },
        { type: 'separator' },
        // Kept here after Later on the update card, until the person restarts
        ...(updater?.status?.state === 'ready' ? [{
          label: `Restart to Update (${updater.status.version})`,
          click: () => updater.installNow()
        }] : []),
        {
          label: 'Check for Updates…',
          click: (_item, win) => {
            checkForUpdatesInteractive(win);
          }
        },
        { type: 'separator' },
        {
          label: 'What’s New',
          click: (_item, win) => windows.send(win, 'menu-whats-new')
        },
        {
          label: `About Recon Browser ${app.getVersion()}`,
          click: (_item, win) => windows.send(win, 'open-about-dialog')
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// Per-request events go to the window whose tab made the request
function sendToRequestWindow(details, channel, payload) {
  const contents = details.webContentsId ? electronWebContents.fromId(details.webContentsId) : null;
  windows.send(windows.windowFor(contents), channel, payload);
}

// Runs once per process: the default session is shared by every window, and each
// webRequest event keeps only one listener.
function setupDefaultSession() {
  protectSession(session.defaultSession);
}

// Runs once per process. Every window shows the update message.
function startUpdater() {
  updater = new Updater((status) => {
    windows.broadcast('updater-status', status);
    buildMenu();
  }, {
    owner: 'neogentrics', repo: 'ReconBrowser',
    userAgent: 'ReconBrowser',
    appName: 'Recon Browser',
    disableEnv: 'RB_DISABLE_UPDATES'
  });
  updater.start();
}

function createWindow() {
  const iconPath = path.join(__dirname, '../../build/icon.png');

  let bounds = { width: 1280, height: 840 };
  const source = windows.active();
  // A window that was open last time comes back where it was, if that is still on a screen
  const kept = sessionStore.waiting;
  const keptPlace = kept?.bounds && onScreen(kept.bounds) ? kept.bounds : null;
  if (keptPlace) {
    bounds = keptPlace;
  } else if (source) {
    const { screen } = require('electron'); // only usable after app 'ready'
    bounds = cascadeBounds(source.getNormalBounds(), screen.getDisplayMatching(source.getBounds()).workArea, {
      taken: windows.all().map(w => w.getNormalBounds())
    });
  }

  const win = new BrowserWindow({
    ...bounds,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#0f111a',
    title: 'Recon Browser',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, '../preload/ui.js'),
      webviewTag: true
    }
  });

  windows.add(win);
  keepTabsOf(win);
  if (kept?.maximized) win.maximize();
  localControl.windowOpened(win);
  lockBrowserWindow(win.webContents, (url) => windows.send(win, 'open-link-new-tab', { url }));
  win.webContents.on('will-attach-webview', (_event, webPreferences) => lockWebviewPreferences(webPreferences));
  win.loadURL(WINDOW_PAGE);
  return win;
}

function onScreen(bounds) {
  const { screen } = require('electron');
  if (!['x', 'y', 'width', 'height'].every(side => Number.isFinite(bounds[side]))) return false;
  const area = screen.getDisplayMatching(bounds).workArea;
  return bounds.x < area.x + area.width - 100 && bounds.x + bounds.width > area.x + 100
    && bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 100;
}

const placeOf = (win) => (win ? { bounds: win.getNormalBounds(), maximized: win.isMaximized() } : {});

/** What this window has open is kept as it changes, and dealt with when it closes. */
function keepTabsOf(win) {
  const key = win.webContents.id;
  sessionStore.claim(key);
  win.on('close', (event) => {
    // On a Mac the browser stays running with no window, and its downloads with it
    const leaving = sessionStore.quitting || (process.platform !== 'darwin' && windows.count === 1);
    const reasons = closeReasons(win, leaving);
    if (reasons) {
      event.preventDefault();
      holdOpen(win, reasons, sessionStore.quitting);
      return;
    }
    sessionStore.place(key, placeOf(win));
  });
  // Windows asks before it signs out or shuts down, and can be told to wait
  win.on('query-session-end', (event) => {
    const reasons = closeReasons(win, true);
    if (!reasons) return;
    event.preventDefault();
    holdOpen(win, reasons, false);
  });
  win.on('closed', () => {
    closeGuard.closed(key);
    sessionStore.closed(key, { last: windows.count === 0 });
  });
  // A window that stays open after all means the browser is not quitting
  win.webContents.on('will-prevent-unload', () => { sessionStore.quitting = false; });
}

// ---- Closing asks first when something typed, or a download, would be lost ----
const closeGuard = new CloseGuard({ downloads: () => downloads.running() });
const held = new Map(); // window id -> what it is being asked about

const tabsOf = (win) => electronWebContents.getAllWebContents()
  .filter(c => !c.isDestroyed() && c.hostWebContents === win.webContents).map(c => c.id);
const closeReasons = (win, leaving) => (win.webContents.isCrashed() ? null
  : closeGuard.reasons(win.webContents.id, { tabs: tabsOf(win), leaving }));

function holdOpen(win, reasons, quitting) {
  sessionStore.quitting = false;
  updater?.cancelRestart();
  held.set(win.webContents.id, { reasons, quitting });
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.send('ask-before-closing', reasons);
}

app.on('before-quit', (event) => {
  const win = windows.all().find(w => closeReasons(w, true));
  if (win) {
    event.preventDefault();
    holdOpen(win, closeReasons(win, true), true);
    return;
  }
  sessionStore.quitting = true;
});

ipcMain.on('close:answer', (event, anyway) => {
  if (!isBrowserUi(event.sender)) return;
  const asked = held.get(event.sender.id);
  held.delete(event.sender.id);
  if (!asked) return;
  if (!anyway) {
    closeGuard.keep();
    return;
  }
  closeGuard.allow(event.sender.id, asked.reasons);
  if (asked.quitting) app.quit();
  else BrowserWindow.fromWebContents(event.sender)?.close();
});
ipcMain.on('close:window', (event) => {
  if (isBrowserUi(event.sender)) BrowserWindow.fromWebContents(event.sender)?.close();
});
ipcMain.on('close:form', (event, changed) => {
  if (isBrowserUi(event.sender)) closeGuard.setForm(event.sender.id, changed === true);
});
// From the pages themselves: only yes or no, and only about their own tab
ipcMain.on('typed:state', (event, waiting) => {
  const { sender, senderFrame: frame } = event;
  // What Claude typed into its own tabs is not the person's
  if (!frame || sender.getType() !== 'webview' || localControl.isClaudeSession(sender.session)) return;
  closeGuard.note(sender.id, `${frame.processId}:${frame.routingId}`, waiting === true, () => {
    try {
      return !frame.isDestroyed();
    } catch {
      return false;
    }
  });
});
ipcMain.on('typed:has', (event, contentsId) => {
  event.returnValue = isBrowserUi(event.sender) && closeGuard.hasTyped(contentsId);
});
ipcMain.on('typed:forget', (event, contentsId) => {
  if (isBrowserUi(event.sender)) closeGuard.forget(contentsId);
});

function keepTabs(event, tabs) {
  if (!isBrowserUi(event.sender)) return;
  sessionStore.update(event.sender.id, tabs, placeOf(BrowserWindow.fromWebContents(event.sender)));
}
ipcMain.on('session:update', keepTabs);
// Asked for as the window goes, so the last change is not lost
ipcMain.on('session:save-now', (event, tabs) => {
  keepTabs(event, tabs);
  event.returnValue = true;
});
// The window asks as it starts, before it opens a first tab
ipcMain.on('session:take', (event) => {
  if (!isBrowserUi(event.sender)) {
    event.returnValue = [];
    return;
  }
  const containers = new Set(['default', ...containerManager.getAll().map(c => c.id)]);
  const spaces = new Set(workspaceManager.getAll().map(w => w.id));
  event.returnValue = sessionStore.tabsFor(event.sender.id)
    // A deleted container's tabs stay gone, as they do from the reopen list
    .filter(tab => containers.has(tab.containerId))
    .map(tab => (spaces.has(tab.workspaceId) ? tab : { ...tab, workspaceId: 'default' }));
});
ipcMain.handle('session:get-setting', () => {
  const settings = historyManager.getSettings();
  let unavailable = '';
  if (!settings.enabled) unavailable = 'Not available while History is off.';
  else if (!historyManager.keepsBetweenRuns()) unavailable = 'Not available while History is cleared when the browser closes.';
  return { reopen: sessionStore.reopen, unavailable };
});
ipcMain.handle('session:set-reopen', (event, on) => (isBrowserUi(event.sender) ? sessionStore.setReopen(on) : sessionStore.reopen));

function openWindow() {
  const win = createWindow();
  win.show();
  win.focus();
  return win;
}

/** Opens addresses the system passed in, once the window's page can take them. */
function showTargets(win, urls, { fresh }) {
  const send = () => {
    if (!win.isDestroyed()) win.webContents.send('open-external-links', { urls, replaceStartTab: fresh });
  };
  if (fresh || win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
  else send();
}

/** A tab with a document another app sent, in the window used last, which comes to the front. */
function showReceived(id) {
  const current = windows.active();
  const win = current || openWindow();
  if (current) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  showTargets(win, [`recon-app://app/received/${id}`], { fresh: !current });
}

/** A second launch that named something to open. False when it named nothing. */
function openAsked(argv, cwd) {
  const urls = launchTargets(argv, { cwd });
  if (!urls.length) return false;
  const current = windows.active();
  if (!current) {
    showTargets(openWindow(), urls, { fresh: true });
    return true;
  }
  if (current.isMinimized()) current.restore();
  current.show();
  current.focus();
  showTargets(current, urls, { fresh: false });
  return true;
}

// App Launching / Detection Logic & Ecosystem Catalog
const RECON_APP_CATALOG = [
  {
    id: 'rt-story-tracker',
    name: 'RT Story Tracker',
    icon: '📚',
    desc: 'Character bibles, series arcs, canon management & timelines',
    webUrl: 'https://recontowers.com/apps/rt-story-tracker/',
    exeNames: ['RT Story Tracker.exe', 'rt-story-tracker.exe', 'StoryTracker.exe'],
    projectDirs: ['StoryTracker', 'StoryTracker-v3.0', 'rt-story-tracker']
  },
  {
    id: 'rt-markdown-reader',
    name: 'RT Markdown Reader',
    icon: '📝',
    desc: 'Distraction-free Markdown editor, manuscript viewer & research notes',
    webUrl: 'https://recontowers.com/apps/rt-markdown-reader/',
    exeNames: ['RT Markdown Reader.exe', 'rt-markdown-reader.exe', 'neo-markdown-reader.exe'],
    projectDirs: ['rt-markdown-reader-v3.11', 'neo-markdown-reader', 'rt-markdown-reader']
  },
  {
    id: 'rt-author-desk',
    name: 'RT Author Desk',
    icon: '✍️',
    desc: 'Creative drafting desk, chapter builder & companion rail',
    webUrl: 'https://recontowers.com/apps/rt-author-desk/',
    exeNames: ['RT Author Desk.exe', 'rt-author-desk.exe', 'author-desk.exe'],
    projectDirs: ['rt-author-desk', 'author-desk']
  },
  {
    id: 'rt-audio-studio',
    name: 'RT Audio Studio',
    icon: '🎙️',
    desc: 'Voice generation, audio stream capture & audio references',
    webUrl: 'https://recontowers.com/apps/rt-audio-studio/',
    exeNames: ['RT Audio Studio.exe', 'rt-audio-studio.exe', 'audio-studio.exe'],
    projectDirs: ['rt-audio-studio', 'audio-studio']
  },
  {
    id: 'rt-press',
    name: 'RT Press',
    icon: '📰',
    desc: 'Book typesetting, EPUB/PDF publishing & print layout',
    webUrl: 'https://recontowers.com/apps/rt-press/',
    exeNames: ['RT Press.exe', 'rt-press.exe', 'press.exe'],
    projectDirs: ['rt-press', 'press']
  }
];

function findLocalAppPath(appName) {
  const platform = process.platform;
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const appEntry = RECON_APP_CATALOG.find(a => a.id === appName || a.name.toLowerCase() === appName.toLowerCase()) || {
    id: appName,
    name: appName,
    exeNames: [`${appName}.exe`],
    projectDirs: [appName]
  };

  if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const roaming = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const searchDirs = [
      path.join(local, 'Programs'),
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      path.join(home, 'Desktop'),
      path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.resolve(__dirname, '../../..'),
      'E:\\Github Projects',
      'D:\\Github Projects',
      'C:\\Github Projects'
    ].filter(Boolean);

    for (const baseDir of searchDirs) {
      if (!fs.existsSync(baseDir)) continue;
      // Direct executable checks
      for (const exeName of appEntry.exeNames) {
        const direct = path.join(baseDir, exeName);
        if (fs.existsSync(direct)) return direct;
      }
      // Subfolder checks
      const candidateFolders = [appEntry.name, appEntry.id, ...(appEntry.projectDirs || [])];
      for (const folder of candidateFolders) {
        for (const exeName of appEntry.exeNames) {
          const checkPaths = [
            path.join(baseDir, folder, exeName),
            path.join(baseDir, folder, 'release', 'win-unpacked', exeName),
            path.join(baseDir, folder, 'dist', 'win-unpacked', exeName),
            path.join(baseDir, folder, 'build', exeName)
          ];
          for (const cp of checkPaths) {
            try {
              if (fs.existsSync(cp)) return cp;
            } catch {}
          }
        }
      }
    }
  } else if (platform === 'darwin') {
    const appNames = [appEntry.name, appEntry.id];
    for (const name of appNames) {
      for (const p of [`/Applications/${name}.app`, path.join(home, 'Applications', `${name}.app`)]) {
        if (fs.existsSync(p)) return p;
      }
    }
  } else if (platform === 'linux') {
    for (const exe of [appEntry.id, appEntry.name.toLowerCase().replace(/\s+/g, '-')]) {
      for (const p of [`/usr/bin/${exe}`, `/opt/${appEntry.name}/${exe}`, `/usr/local/bin/${exe}`]) {
        if (fs.existsSync(p)) return p;
      }
    }
    const devBases = ['/mnt/e/Github Projects', '/mnt/d/Github Projects', path.resolve(__dirname, '../../..')];
    for (const base of devBases) {
      for (const folder of (appEntry.projectDirs || [])) {
        for (const exe of appEntry.exeNames) {
          const cp = path.join(base, folder, 'release', 'win-unpacked', exe);
          if (fs.existsSync(cp)) return cp;
        }
      }
    }
  }

  return null;
}

// IPC Handlers
// DNS-over-HTTPS: one saved choice for every window, applied before anything uses the network
const dnsSettings = new DnsSettings(app.getPath('userData'));

function applyDohConfig() {
  if (!app.configureHostResolver) return;
  try {
    app.configureHostResolver(resolverConfig(dnsSettings));
    console.log(dnsSettings.enabled
      ? `[Recon Network] DoH on (${labelOf(dnsSettings.provider)}), secure mode`
      : '[Recon Network] DoH off: system DNS');
  } catch (err) {
    console.error('[Recon Network] Failed to configure host resolver:', err);
  }
}

ipcMain.on('toggle-doh', (event, enabled) => {
  dnsSettings.setEnabled(enabled);
  applyDohConfig();
});

ipcMain.handle('dns:get', () => dnsSettings.state());
ipcMain.handle('dns:set-provider', (event, id) => {
  if (dnsSettings.choose(id)) {
    applyDohConfig();
    windows.broadcast('dns-changed', dnsSettings.state());
  }
  return dnsSettings.state();
});

/** True when the browser can look a name up right now, the way a page load would. */
async function ownLookupWorks() {
  let timer;
  try {
    await Promise.race([
      session.defaultSession.resolveHost('example.com', { cacheUsage: 'disallowed' }),
      new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('timed out')), 6000); })
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('protection:get', () => badSites.state());
ipcMain.handle('protection:save', (_event, next) => {
  const state = badSites.save(next);
  updateBadSiteLists();
  return { ...state, updating: badSites.running !== null };
});
// "Continue anyway for this site", until the browser is closed
ipcMain.handle('protection:allow', (_event, listed) => badSites.allow(listed));
ipcMain.handle('protection:check-typed', (_event, address) => lookalike.check(address));

/** Downloads the public lists if that is switched on and due, and tells the windows. */
function updateBadSiteLists(options) {
  if (!badSites.settings.updateLists || !badSites.settings.blockBadSites) {
    windows.broadcast('protection-changed', badSites.state());
    return;
  }
  const job = badSites.refresh(options);
  windows.broadcast('protection-changed', badSites.state());
  job.then(() => windows.broadcast('protection-changed', badSites.state()));
}

// Settings → Test DoH: asks each provider of the choice, and tries the browser's own lookup
ipcMain.handle('dns:test', async () => {
  const { provider, enabled } = dnsSettings;
  const [results, ownLookup] = await Promise.all([
    checkChoice(provider, { fetchIt: (url, options) => require('electron').net.fetch(url, options) }),
    ownLookupWorks()
  ]);
  return { provider, label: labelOf(provider), lines: checkReport({ results, enabled, ownLookup }) };
});

// A page failed. If a lookup through the same resolver fails too, the DNS provider
// is what cannot be reached, and the window should say that.
ipcMain.handle('dns:explain-failure', async (event, errorCode) => {
  if (!dnsSettings.enabled) return null;
  if (!await ownLookupWorks()) return { reason: unreachableMessage(dnsSettings.provider) };
  // Quad9 answers "no such address" for the domains it blocks
  return errorCode === -105 && CHOICES[dnsSettings.provider][0] === 'quad9'
    ? { note: 'Quad9 blocks known malware domains, which look like this, and may occasionally block a harmless site. If you trust this address, you can choose another provider in Settings → Privacy & Shields.' }
    : null;
});

ipcMain.on('toggle-shields', (event, enabled) => {
  shieldsEnabled = enabled;
  refreshWebRtcPolicy();
  console.log(`[Recon Shields] Global State toggled: ${shieldsEnabled ? 'ACTIVE' : 'DISABLED'}`);
});

ipcMain.on('set-site-shields', (event, { host, enabled }) => {
  if (!host) return;
  const cleanHost = host.toLowerCase().trim();
  const baseHost = cleanHost.replace(/^www\./, '');
  if (enabled) {
    pausedHosts.delete(cleanHost);
    pausedHosts.delete(baseHost);
  } else {
    pausedHosts.add(cleanHost);
    pausedHosts.add(baseHost);
  }
  refreshWebRtcPolicy();
  console.log(`[Recon Shields] Host ${cleanHost} (${baseHost}) set to: ${enabled ? 'ACTIVE' : 'PAUSED'}`);
});

ipcMain.handle('launch-or-open-app', async (event, { appName, storeUrl }) => {
  const localExe = findLocalAppPath(appName);
  if (localExe) {
    try {
      if (process.platform === 'darwin') {
        spawn('open', ['-a', localExe], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn(localExe, [], { detached: true, stdio: 'ignore' }).unref();
      }
      return { launched: true, path: localExe };
    } catch (err) {
      console.error(`Failed to spawn ${localExe}:`, err);
    }
  }

  // Not installed or spawn failed -> return url to navigate
  return { launched: false, url: storeUrl };
});

ipcMain.on('reset-blocked-count', () => {
  blockedCount = 0;
});

ipcMain.handle('get-app-info', () => {
  const root = path.join(__dirname, '..', '..');
  return {
    name: 'Recon Browser',
    version: app.getVersion() || '1.2.0',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    os: `${process.platform} ${process.arch}`,
    osName: `${os.type()} ${os.release()} (${process.arch})`,
    theme: lockTag(root, 'theme.lock'),
    core: lockTag(root, 'core.lock'),
    licences: LICENCES,
    year: new Date().getFullYear()
  };
});

// About > Check for Updates: the answer is shown on the page, with when it was asked
ipcMain.handle('update:check', async () => {
  if (!updater) return { state: 'error', message: 'Updates are not being checked in this copy.', checkedAt: Date.now() };
  const status = await updater.check({ silent: false });
  return { ...status, current: app.getVersion(), url: status.url || updater.status?.url || updater.releasesUrl, checkedAt: Date.now() };
});

ipcMain.handle('whats-new:get', (_event, { onStart } = {}) => whatsNew.ask({ onStart }));

ipcMain.handle('about:open-notices', async () => {
  const files = bundledNoticeFiles();
  if (!files.length) return { error: 'The full notices come with the installed program. They are not in this development copy.' };
  for (const file of files) await shell.openPath(file);
  return { opened: files.length };
});

ipcMain.on('open-external-url', (event, url) => {
  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    shell.openExternal(url);
  }
});

// Opened in a Recon Browser tab. Handing it to the system could come straight back
// here (when this is the default browser) without the address.
function openUpdatePage(win) {
  windows.send(win, 'open-link-new-tab', { url: updater?.status?.url || updater?.releasesUrl || 'https://github.com/neogentrics/ReconBrowser/releases/latest' });
}

async function checkForUpdatesInteractive(win) {
  if (!updater) return;
  const res = await updater.check({ silent: false });
  // Chosen after the check: the window that asked may have been closed meanwhile
  const parent = windows.all().includes(win) ? win : windows.active();
  const opts = { type: 'info', title: 'Check for Updates', buttons: ['OK'] };
  if (res.state === 'current') {
    dialog.showMessageBox(parent, { ...opts, message: 'You’re up to date', detail: `Recon Browser ${app.getVersion()} is the latest version.` });
  } else if (res.state === 'available') {
    const { response } = await dialog.showMessageBox(parent, {
      ...opts,
      message: `Version ${res.version} is available`,
      detail: 'This copy can’t update itself. Download the new version from the Releases page.',
      buttons: ['Open Download Page', 'Later'],
      defaultId: 0,
      cancelId: 1
    });
    if (response === 0) openUpdatePage(parent);
  } else if (res.state === 'ready') {
    const { response } = await dialog.showMessageBox(parent, {
      ...opts,
      message: `Version ${res.version} is ready to install`,
      detail: 'Restart Recon Browser now to update, or it will install the next time you quit.',
      buttons: ['Restart to update', 'Later'],
      defaultId: 0,
      cancelId: 1
    });
    if (response === 0) updater.installNow();
  } else if (res.state === 'unsupported') {
    dialog.showMessageBox(parent, { ...opts, message: 'No updates for this computer', detail: res.message });
  } else if (res.state === 'downloading') {
    dialog.showMessageBox(parent, { ...opts, message: `Version ${res.version} is downloading`, detail: 'You’ll be asked to restart when it’s ready.' });
  } else {
    dialog.showMessageBox(parent, {
      ...opts,
      type: 'warning',
      message: 'Couldn’t check for updates',
      detail: `${res.message || 'Check your internet connection and try again.'}\n\nYou can always find new versions at:\n${updater.releasesUrl}`
    });
  }
}

ipcMain.on('copy-to-clipboard', (event, text) => {
  clipboard.writeText(text);
});

ipcMain.on('check-updates-manual', (event) => {
  checkForUpdatesInteractive(windows.windowFor(event.sender));
});

ipcMain.on('install-update-now', () => {
  if (updater) updater.installNow();
});

// A window opened after an update was found asks for it here
ipcMain.handle('update:get-status', () => updater?.status || { state: 'idle' });
ipcMain.on('update:open-page', (event) => openUpdatePage(windows.windowFor(event.sender)));

// Latest versions of the other Recon Towers apps, for the nudge in the apps panel
let versions = null;
function checkAppVersions(options) {
  if (process.env.RB_DISABLE_UPDATES) return Promise.resolve({ state: 'unavailable', apps: {} });
  // Tests may point this at a server on this computer, and nowhere else
  const testUrl = /^http:\/\/127\.0\.0\.1:\d+\//.test(process.env.RB_VERSIONS_URL || '') ? process.env.RB_VERSIONS_URL : null;
  versions ??= new Versions({
    file: path.join(app.getPath('userData'), 'versions-cache.json'),
    ...(testUrl ? { url: testUrl } : {})
  });
  return versions.check(options);
}

ipcMain.handle('app-versions:check', async (event, { force } = {}) => {
  const answer = await checkAppVersions({ force: Boolean(force) });
  const peers = appLinkInstance ? await appLinkInstance.list() : [];
  return { state: answer.state, updates: updatesFor(answer, peers) };
});

// ==========================================================================
// Password Vault IPC Handlers (v1.4.0)
// ==========================================================================
// The window lists logins without passwords. It asks for one only when it is used.
ipcMain.handle('vault:get-all', () => withoutPasswords(vault.getAll()));
ipcMain.handle('vault:get-for-domain', (event, domain) => withoutPasswords(vault.getForDomain(domain)));
ipcMain.handle('vault:get-password', (event, id) => vault.passwordFor(id));

// The details "Fill in my details" uses. Only the browser's own window may ask.
let myDetails = null;
const details = () => (myDetails ||= createMyDetails({
  userData: app.getPath('userData'),
  safe: {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data)
  }
}));
ipcMain.handle('details:get', (event) => (isBrowserUi(event.sender) ? details().get() : { details: {}, problem: '' }));
ipcMain.handle('details:save', (event, values) => {
  if (!isBrowserUi(event.sender)) return false;
  try {
    details().set(values);
    return true;
  } catch (err) {
    console.error('[My details] Not saved:', err.message);
    return false;
  }
});
ipcMain.handle('vault:copy-password', (event, id) => {
  const password = vault.passwordFor(id);
  if (password === null) return false;
  clipboard.writeText(password);
  return true;
});
ipcMain.handle('vault:save', (event, cred) => withoutPasswords([vault.addOrUpdate(cred)])[0]);
ipcMain.handle('vault:delete', (event, id) => vault.delete(id));
ipcMain.handle('vault:generate-password', (event, options) => vault.generatePassword(options));
ipcMain.handle('vault:is-available', () => vault.isAvailable());
ipcMain.handle('vault:protection', () => vaultProtection({
  platform: process.platform,
  available: vault.isAvailable(),
  backend: process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function' ? safeStorage.getSelectedStorageBackend() : ''
}));

// ==========================================================================
// Browsing History IPC Handlers (v1.4.0)
// ==========================================================================
// Cookies and cache belong to sessions: the browser's own and each container's.
async function clearSiteData({ cookies = false, cache = false }) {
  if (!cookies && !cache) return;
  const partitions = new Set(['persist:recon_default', ...containerManager.getAll().map(c => containerManager.getPartitionKey(c.id))]);
  const sessions = [session.defaultSession, ...[...partitions].map(p => session.fromPartition(p))];
  await Promise.all(sessions.flatMap(ses => [
    ...(cookies ? [ses.clearStorageData()] : []),
    ...(cache ? [ses.clearCache()] : [])
  ]));
}
ipcMain.handle('history:get-settings', () => historyManager.getSettings());
ipcMain.handle('history:set-settings', (event, patch) => {
  const settings = historyManager.setSettings(patch);
  sessionStore.refresh();
  return settings;
});
ipcMain.handle('history:usage', () => historyManager.usage());
ipcMain.handle('history:clear-data', async (event, { range, kinds = {} }) => {
  if (kinds.history) historyManager.clear(range);
  await clearSiteData(kinds);
  return true;
});
ipcMain.handle('history:get-all', () => historyManager.getAll());
ipcMain.handle('history:start-tiles', () => historyManager.startTiles());
ipcMain.handle('history:get-grouped', (event, query) => historyManager.getGroupedByDay(query));
ipcMain.handle('history:add', (event, item) => historyManager.add(item));
ipcMain.handle('history:delete', (event, id) => historyManager.delete(id));
ipcMain.handle('history:clear', (event, range) => historyManager.clear(range));
ipcMain.handle('history:set-clear-on-quit', (event, val) => {
  const clear = historyManager.setSettings({ exit: { history: Boolean(val) } }).exit.history;
  sessionStore.refresh();
  return clear;
});

// ==========================================================================
// Default Browser Integration IPC (v1.4.0)
// ==========================================================================
const defaultBrowser = createDefaultBrowser({ app, shell });
ipcMain.handle('default-browser:status', () => defaultBrowser.status());
ipcMain.handle('default-browser:set', () => defaultBrowser.set());

// ==========================================================================
// Zero-Knowledge Sync & Encrypted Backup IPC (v1.5.0)
// ==========================================================================
ipcMain.handle('sync:get-config', () => syncManager.getConfig());
ipcMain.handle('sync:save-config', (event, cfg) => syncManager.saveConfig(cfg));
ipcMain.handle('sync:select-folder', async (event) => {
  const res = await dialog.showOpenDialog(dialogParent(event), {
    title: 'Select Folder for Zero-Knowledge Sync',
    properties: ['openDirectory', 'createDirectory']
  });
  if (!res.canceled && res.filePaths.length > 0) {
    return res.filePaths[0];
  }
  return null;
});

// Logins and history from a backup or another device are added here. Bookmarks
// and settings live in the window, so only those are handed back to it.
function takeIn(data = {}) {
  const logins = vault.mergeIn(data.vault);
  const visits = historyManager.merge(data.history);
  return {
    added: { logins: logins.added, history: visits.added },
    updatedLogins: logins.updated,
    forWindow: { bookmarks: data.bookmarks, bookmarkFolders: data.bookmarkFolders,
      bookmarkFolderOrder: data.bookmarkFolderOrder, bookmarkFolderChanges: data.bookmarkFolderChanges,
      settings: data.settings }
  };
}

ipcMain.handle('sync:execute-now', async (event, { passphrase, localData }) => {
  try {
    if (syncManager.chosenCategories().vault) vault.assertReadable();
    // The window does not hold the passwords: the vault is added here
    const result = syncManager.executeFolderSync(passphrase, { ...localData, vault: vault.getAll() });
    const { forWindow, ...counts } = takeIn(result.mergedData);
    return { ...result, ...counts, mergedData: forWindow };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('sync:create-backup', async (event, { passphrase, data }) => {
  try {
    vault.assertReadable(); // not a "complete" backup without the logins
    const today = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(dialogParent(event), {
      title: 'Save Encrypted Recon Browser Backup',
      defaultPath: `ReconBrowser-Backup-${today}.reconbackup`,
      filters: [{ name: 'Recon Browser Backup', extensions: ['reconbackup'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    const r = syncManager.createBackup(res.filePath, passphrase, { ...data, vault: vault.getAll() });
    return { success: true, path: r.path };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('sync:restore-backup', async (event, { passphrase }) => {
  try {
    const res = await dialog.showOpenDialog(dialogParent(event), {
      title: 'Select Recon Browser Backup to Restore',
      filters: [{ name: 'Recon Browser Backup', extensions: ['reconbackup'] }],
      properties: ['openFile']
    });
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const { forWindow, ...counts } = takeIn(syncManager.restoreBackup(res.filePaths[0], passphrase));
    return { success: true, ...counts, data: forWindow };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// Universal Importer & Exporter (Chrome, Brave, Firefox, Edge, Safari)
ipcMain.handle('sync:import-bookmarks-html', async (event) => {
  try {
    const res = await dialog.showOpenDialog(dialogParent(event), {
      title: 'Import Bookmarks (Chrome, Brave, Firefox, Edge, Safari)',
      filters: [{ name: 'HTML Bookmarks File', extensions: ['html', 'htm'] }],
      properties: ['openFile']
    });
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const content = fs.readFileSync(res.filePaths[0], 'utf8');
    const bookmarks = parseBookmarksHtml(content);
    return { success: true, bookmarks, count: bookmarks.length };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('sync:export-bookmarks-html', async (event, bookmarks) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(dialogParent(event), {
      title: 'Export Bookmarks to Standard HTML',
      defaultPath: `bookmarks_${today}.html`,
      filters: [{ name: 'HTML File', extensions: ['html'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    const html = exportBookmarksToHtml(bookmarks);
    fs.writeFileSync(res.filePath, html, 'utf8');
    return { success: true, path: res.filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('sync:import-vault-csv', async (event) => {
  try {
    const res = await dialog.showOpenDialog(dialogParent(event), {
      title: 'Import Passwords CSV (Bitwarden, Chrome, Firefox, Brave, 1Password)',
      filters: [{ name: 'CSV File', extensions: ['csv'] }],
      properties: ['openFile']
    });
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const content = fs.readFileSync(res.filePaths[0], 'utf8');
    const creds = parseVaultCsv(content);
    let added = 0;
    for (const c of creds) {
      vault.addOrUpdate(c);
      added++;
    }
    return { success: true, count: added };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('sync:export-vault-csv', async (event) => {
  try {
    const all = vault.getAll();
    const today = new Date().toISOString().slice(0, 10);
    // The file is plain text: say so before anything is written
    const sure = await dialog.showMessageBox(dialogParent(event), {
      type: 'warning',
      title: 'Export Passwords to CSV',
      message: 'Export your passwords to a file?',
      detail: 'A CSV file is not encrypted. Anyone who can open the file can read every password in it. Save it somewhere private, and delete it when you are done.',
      buttons: ['Export', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    });
    if (sure.response !== 0) return { canceled: true };
    const res = await dialog.showSaveDialog(dialogParent(event), {
      title: 'Export Passwords to CSV',
      defaultPath: `recon_passwords_${today}.csv`,
      filters: [{ name: 'CSV File', extensions: ['csv'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    const csv = exportVaultToCsv(all);
    fs.writeFileSync(res.filePath, csv, 'utf8');
    return { success: true, path: res.filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ==========================================================================
// Offline Research Archives IPC (v1.5.0)
// ==========================================================================
ipcMain.handle('archive:save-active-tab', async (event, metadata) => {
  try {
    const { webContentsId, ...details } = metadata || {};
    const contents = Number.isInteger(webContentsId) ? electronWebContents.fromId(webContentsId) : null;
    const saved = await archiveManager.savePageArchive(tabToArchive(contents, event.sender), details);
    return { success: true, archive: saved };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('archive:open', (event, id) => {
  try {
    return { success: true, url: pathToFileURL(archiveManager.prepareForViewing(id)).href };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('archive:get-all', () => archiveManager.getAll());
ipcMain.handle('archive:search', (event, query) => archiveManager.search(query));
ipcMain.handle('archive:delete', (event, id) => archiveManager.delete(id));

// ==========================================================================
// Shields 2.0 & Live Network Inspector IPC (v1.5.0)
// ==========================================================================
ipcMain.handle('shields:get-subscriptions', () => filterLists.state());
ipcMain.handle('shields:save-subscriptions', (event, choices) => filterLists.save(choices));
ipcMain.handle('network-inspector:get-logs', (event, tabId) => shieldsManager.getTabLogs(tabId));
ipcMain.handle('network-inspector:clear-logs', (event, tabId) => {
  shieldsManager.clearTabLogs(tabId);
  return true;
});
ipcMain.handle('zapper:get-rules', (event, domain) => shieldsManager.getZapperRulesForDomain(domain));
ipcMain.handle('zapper:add-rule', (event, { domain, selector }) => shieldsManager.addZapperRule(domain, selector));
ipcMain.handle('zapper:remove-rule', (event, { domain, selector }) => shieldsManager.removeZapperRule(domain, selector));

// ==========================================================================
// Author Desk Companion Rail & Audio Studio Grabber IPC (v1.6.0)
// ==========================================================================
ipcMain.handle('companion:get-notes', () => companionRailManager.getAllNotes());
ipcMain.handle('companion:save-note', (event, note) => companionRailManager.saveNote(note));
ipcMain.on('companion:save-note-sync', (event, note) => {
  const saved = Boolean(windows.all().some(w => w.webContents === event.sender) && companionRailManager.saveNote(note));
  // A window that stays open takes back a chosen "Restart to update"
  if (!saved) updater?.cancelRestart();
  event.returnValue = saved;
});
ipcMain.handle('companion:delete-note', (event, id) => companionRailManager.deleteNote(id));
ipcMain.handle('companion:append-snippet', (event, { noteId, data }) => companionRailManager.appendSnippet(noteId, data));
ipcMain.handle('companion:export-note-md', async (event, { title, content }) => {
  try {
    const safeTitle = (title || 'companion_note').replace(/[^a-zA-Z0-9_-]/g, '_');
    const res = await dialog.showSaveDialog(dialogParent(event), {
      title: 'Export Note to Markdown',
      defaultPath: `${safeTitle}.md`,
      filters: [{ name: 'Markdown File', extensions: ['md', 'markdown'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { success: true, path: res.filePath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('audio-grabber:set-auto-detect', (_event, on) => { detectAudio = on !== false; });
ipcMain.handle('audio-grabber:show-clip', (_event, id) => {
  const file = clipFile(String(id), audioGrabberManager);
  if (!file || !fs.existsSync(file)) return false;
  shell.showItemInFolder(file);
  return true;
});
ipcMain.handle('audio-grabber:get-detected', (event, tabId) => audioGrabberManager.getDetectedMedia(tabId));
ipcMain.handle('audio-grabber:record-detected', (event, { tabId, mediaItem }) => {
  audioGrabberManager.recordDetectedMedia(tabId, mediaItem);
  return true;
});
/** The tab with this id, when it is one of the asking window's. */
const askedTab = (event, contentsId) =>
  tabOfWindow(Number.isInteger(contentsId) ? electronWebContents.fromId(contentsId) : null, event.sender.id);

ipcMain.handle('audio-grabber:can-preview', async (event, contentsId) => {
  await containerManager.proxiesApplied();
  return previewAllowed(askedTab(event, contentsId), containerManager);
});
ipcMain.handle('audio-grabber:download-clip', async (event, params) => {
  try {
    await containerManager.proxiesApplied();
    const saved = await audioGrabberManager.downloadClip(params, fetchAsTab(askedTab(event, params?.contentsId)));
    return { success: true, clip: saved };
  } catch (err) {
    return { success: false, error: err.message };
  }
});
ipcMain.handle('audio-grabber:get-saved-clips', () => audioGrabberManager.getSavedClips());
ipcMain.handle('audio-grabber:delete-clip', (event, id) => audioGrabberManager.deleteClip(id));

// ==========================================================================
// Recon Containers & Isolated Persona Jars IPC (v1.7.0)
// ==========================================================================
ipcMain.handle('containers:get-all', () => containerManager.getAll());
ipcMain.handle('containers:get', (event, id) => containerManager.getContainer(id));
const tellWindows = (channel, payload) => BrowserWindow.getAllWindows().forEach(win => win.webContents.send(channel, payload));
ipcMain.handle('containers:save', async (event, data) => {
  const saved = containerManager.saveContainer(data);
  await containerManager.proxiesApplied(); // before the window opens a tab with it
  refreshWebRtcPolicy();
  tellWindows('containers-changed');
  return saved;
});
ipcMain.handle('containers:delete', async (event, id) => {
  if (!id || id === 'default') return false;
  tellWindows('container-removed', { id });
  await new Promise(resolve => setTimeout(resolve, 300)); // its tabs close before its data is erased
  const removed = containerManager.deleteContainer(id);
  tellWindows('containers-changed');
  return removed;
});
ipcMain.handle('containers:test-proxy', (event, rules) => containerManager.testProxy(rules));
ipcMain.handle('containers:clear-data', (event, id) => containerManager.clearContainerData(id));
ipcMain.handle('containers:wipe-ephemeral', (event, key) => containerManager.wipeEphemeralPartition(key));
ipcMain.handle('containers:get-partition-key', (event, { containerId, isEphemeral, ephemeralId }) => {
  return containerManager.getPartitionKey(containerId, isEphemeral, ephemeralId);
});

// ==========================================================================
// Recon App Link & Research Clips (v1.3.0)
// ==========================================================================
let appLinkInstance = null;
let linksMemory = null;
const linksFile = () => path.join(app.getPath('userData'), 'links.bin');

function isSecureStorage() {
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) return false;
  if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === 'basic_text' || backend === 'unknown') return false;
  }
  return true;
}

function loadLinks() {
  if (linksMemory) return { ...linksMemory };
  // Nothing saved: the system's key store is left alone. Asking it can stall the whole app when it is locked.
  if (!fs.existsSync(linksFile()) || !isSecureStorage()) return {};
  try {
    const raw = fs.readFileSync(linksFile());
    const decrypted = safeStorage.decryptString(raw);
    const parsed = JSON.parse(decrypted);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveLinks(links) {
  if (isSecureStorage()) {
    try {
      const encrypted = safeStorage.encryptString(JSON.stringify(links));
      fs.writeFileSync(linksFile(), encrypted);
    } catch (e) {
      linksMemory = { ...links };
    }
  } else {
    // Kept in memory only until app closes, never in plain text
    linksMemory = { ...links };
  }
}

async function initAppLink() {
  if (appLinkInstance) return;
  const shared = sharedFolder({ home: app.getPath('home') });
  const userData = app.getPath('userData');

  appLinkInstance = new AppLink({
    folder: shared,
    dataDir: userData,
    version: app.getVersion() || '1.3.0',
    load: loadLinks,
    save: saveLinks,
    ask: async ({ name }) => {
      const { response } = await dialog.showMessageBox(windows.active(), {
        type: 'question',
        title: 'App Link Request',
        message: `Link ${name} with Recon Browser?`,
        detail: `${name} wants to link with Recon Browser. This allows sending documents between apps.\n\nOnly approve if you requested this in ${name}.`,
        buttons: ['Link Apps', 'Don’t Link'],
        defaultId: 0,
        cancelId: 1
      });
      return response === 0;
    },
    open: async ({ from, name, text, path: file }) => {
      const doc = file ? readSent(file) : { name, text };
      if (!doc) throw new LinkError('bad_request', 'Recon Browser can only open a text or Markdown file on this computer, up to 8 MB.');
      showReceived(receivedDocs.add({ from, ...doc }));
    }
  });

  try {
    await appLinkInstance.start();
    console.log('[App Link] Recon Browser presence registered on App Link');
  } catch (err) {
    console.error('[App Link] Failed to start App Link presence:', err);
  }
}

// App Link IPC Handlers
ipcMain.handle('app-link:get-status', async () => {
  if (!appLinkInstance) await initAppLink();
  const rawPeers = appLinkInstance ? await appLinkInstance.list() : [];

  const catalogWithStatus = RECON_APP_CATALOG.map(cat => {
    const peer = rawPeers.find(p => p.id === cat.id);
    const localExe = findLocalAppPath(cat.id);
    return {
      id: cat.id,
      name: cat.name,
      icon: cat.icon,
      desc: cat.desc,
      webUrl: cat.webUrl,
      version: peer?.version || '',
      running: !!peer?.running,
      linked: !!peer?.linked,
      installed: !!localExe,
      localPath: localExe || ''
    };
  });

  // Also include any other running App Link peers not in catalog
  for (const p of rawPeers) {
    if (!catalogWithStatus.some(c => c.id === p.id)) {
      catalogWithStatus.push({
        id: p.id,
        name: p.name,
        icon: '⚡',
        desc: 'Recon Towers App Link Peer',
        webUrl: 'https://recontowers.com',
        version: p.version || '',
        running: !!p.running,
        linked: !!p.linked,
        installed: true,
        localPath: ''
      });
    }
  }

  return {
    enabled: true,
    apps: catalogWithStatus
  };
});

ipcMain.handle('app-link:pair-with', async (event, appId) => {
  if (!appLinkInstance) await initAppLink();
  try {
    const res = await appLinkInstance.pairWith(appId);
    return { success: true, name: res.name, id: res.id };
  } catch (err) {
    return {
      success: false,
      code: err.code || 'failed',
      message: toPlainWords(err, appId)
    };
  }
});

ipcMain.handle('app-link:unlink', async (event, appId) => {
  if (!appLinkInstance) return { success: true };
  await appLinkInstance.unlink(appId);
  return { success: true };
});

// Reader View's pictures, for a tab whose proxy the browser window doesn't share
ipcMain.handle('reader:load-pictures', (event, { contentsId, addresses } = {}) => readerPictures({
  contents: Number.isInteger(contentsId) ? electronWebContents.fromId(contentsId) : null,
  ownerId: event.sender.id,
  windowSession: event.sender.session,
  addresses,
  ownRules: (ses) => localControl.isClaudeSession(ses)
}));

ipcMain.handle('app-link:format-clip', (event, clipOptions) => {
  return buildClipDocument(clipOptions);
});

ipcMain.handle('app-link:clean-html', (event, html) => {
  return htmlToCleanMarkdown(html);
});

ipcMain.handle('app-link:send-clip', async (event, { appId, clipOptions }) => {
  if (!appLinkInstance) await initAppLink();
  const clip = buildClipDocument(clipOptions);

  try {
    const res = await appLinkInstance.sendClip(appId, {
      name: clip.fileName,
      text: clip.markdown
    });
    return {
      success: true,
      name: res.name,
      fileName: clip.fileName
    };
  } catch (err) {
    return {
      success: false,
      code: err.code || 'failed',
      message: toPlainWords(err, appId)
    };
  }
});

// Decentralized Gateway IPC Handlers (v1.9.0)
ipcMain.handle('ipfs:resolve', async (event, { uri, preferredGateway }) => {
  return await ipfsManager.resolveUrl(uri, preferredGateway);
});
ipcMain.handle('ipfs:check-local', async (event, { port }) => {
  return await ipfsManager.checkLocalNode(port);
});
ipcMain.handle('ipfs:get-gateways', () => {
  return ipfsManager.getGatewayList();
});
ipcMain.handle('gemini:fetch', async (event, { url, contentsId }) => {
  await containerManager.proxiesApplied();
  const refusal = geminiRefusal(askedTab(event, contentsId), containerManager);
  if (refusal) return { status: 53, error: refusal, url };
  try {
    return await geminiManager.fetch(url);
  } catch (err) {
    console.warn('[Gemini]', err.message);
    return { failed: true, error: plainGeminiError(err), url };
  }
});
ipcMain.handle('migration:audit', async () => {
  return await migrationManager.runAuditAndMigrate();
});

// Recon Spotlight Search IPC Handlers (v1.10.0)
ipcMain.handle('spotlight:search', async (event, { query, context }) => {
  return await spotlightManager.search(query, context);
});

// Workspaces & Project Tab Groups IPC Handlers (v1.10.0)
ipcMain.handle('workspaces:get-all', () => {
  return workspaceManager.getAll();
});
const announceWorkspaces = (event, change = {}) =>
  windows.broadcast('workspaces-changed', change, { except: windows.windowFor(event.sender) });
ipcMain.handle('workspaces:create', (event, { name, icon, color }) => {
  const created = workspaceManager.create(name, icon, color);
  announceWorkspaces(event);
  return created;
});
ipcMain.handle('workspaces:update', (event, { id, updates }) => {
  const updated = workspaceManager.update(id, updates);
  announceWorkspaces(event);
  return updated;
});
ipcMain.handle('workspaces:delete', (event, { id }) => {
  const result = workspaceManager.delete(id);
  if (result.success) announceWorkspaces(event, { deletedId: id });
  return result;
});
ipcMain.handle('workspaces:set-active', (event, { id }) => {
  return workspaceManager.setActive(id);
});

// A tab dragged, or sent from its menu, to another window. Only browser windows may ask.
const tabMoves = new TabMoves();
const askingWindow = (event) => {
  const win = windows.windowFor(event.sender);
  return win && win.webContents === event.sender ? win : null;
};
/** The window the tab left drops it, once another has it. */
const leaveBehind = (offer) => {
  if (!offer.from.isDestroyed()) offer.from.webContents.send('tab-moved-away', { tabId: offer.tab.tabId });
};
ipcMain.on('tab-move:offer', (event, { token, tab } = {}) => {
  const win = askingWindow(event);
  if (win) tabMoves.offer(win, token, tab);
});
// The drag is over. A drop in another window may still be asking, so it has a moment.
ipcMain.on('tab-move:end', (event, { token } = {}) => {
  if (askingWindow(event)) setTimeout(() => tabMoves.end(token), 1000);
});
const askToMove = (win, options) => dialog.showMessageBox(win, options);
ipcMain.handle('tab-move:take', async (event, { token } = {}) => {
  const win = askingWindow(event);
  const offer = win && tabMoves.take(token, win);
  if (!offer || !await mayLeave(offer, askToMove)) return null;
  leaveBehind(offer);
  return offer.tab;
});
// Into a window of its own: dropped away from every tab strip, or chosen in the tab's menu
ipcMain.handle('tab-move:detach', async (event, { token, at } = {}) => {
  const source = askingWindow(event);
  if (!source) return false;
  await new Promise(resolve => setTimeout(resolve, 200)); // a drop in another window wins
  const offer = tabMoves.take(token);
  if (!offer || offer.from !== source || !await mayLeave(offer, askToMove)) return false;
  const win = openWindow();
  if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) win.setPosition(Math.round(at.x - 120), Math.round(at.y - 20));
  win.webContents.once('did-finish-load', () => {
    if (win.isDestroyed()) return;
    win.webContents.send('adopt-tab', offer.tab);
    leaveBehind(offer);
  });
  return true;
});

// Right-click menus on the window's tabs and bookmarks. Only a browser window may ask.
ipcMain.handle('menu:show', (event, request) => {
  const win = windows.windowFor(event.sender);
  if (!win || win.webContents !== event.sender) return null;
  const { kind, state, at } = request || {};
  return showContextMenu({ Menu, window: win, kind, state, at, zoom: event.sender.getZoomFactor() });
});

// Context menu & history logging on web contents
app.on('web-contents-created', (event, contents) => {
  if (contents.getType() === 'webview') {
    const contentsId = contents.id;
    controlPopups(contents, (url, background) => {
      // Once the tab is closed there is nothing to open beside, and no container to take
      if (contents.isDestroyed()) return false;
      return windows.send(windows.windowFor(contents), 'open-link-new-tab', { url, contentsId, background });
    }, (details, opener) => {
      if (opener.isDestroyed() || clickGuard.mayOpen({ id: opener.id, from: opener.getURL(), url: details.url, sendsForm: Boolean(details.postBody) })) return true;
      held(details.url, 'tab');
      return false;
    });
    // The window says what was stopped, over the tab it happened in
    const held = (url, how) => {
      if (contents.isDestroyed()) return;
      windows.send(windows.windowFor(contents), 'click-held', { contentsId, url, how, keep: contents.session.isPersistent() });
    };
    contents.on('did-navigate', () => clickGuard.loaded(contentsId));
    contents.once('destroyed', () => clickGuard.forget(contentsId));
    contents.on('will-navigate', (event, url) => {
      const visited = contents.navigationHistory.getAllEntries().map(entry => entry.url);
      if (clickGuard.mayMove({ id: contentsId, from: contents.getURL(), url, visited })) return;
      event.preventDefault();
      held(url, 'move');
    });
    contents.once('destroyed', () => downloads.forget(contentsId));
    // Ctrl and the mouse wheel over a page
    contents.on('zoom-changed', (_e, way) => {
      windows.send(windows.windowFor(contents), 'page-zoom', { contentsId, direction: way === 'in' ? 1 : -1 });
    });

    // The sounds found belong to the page that played them, not to the next one
    contents.on('did-navigate', () => {
      audioGrabberManager.clearDetectedMedia(contentsId);
      windows.send(windows.windowFor(contents), 'media-detected-update', {});
    });
    contents.once('destroyed', () => audioGrabberManager.clearDetectedMedia(contentsId));

    // A site kept for one container opens there when a tab outside it goes to it
    contents.on('will-navigate', (event, url) => {
      const target = !event.defaultPrevented && containerManager.assignedElsewhere(contents.session, url);
      if (!target) return;
      event.preventDefault();
      contents.hostWebContents?.send('open-in-assigned-container', { url, containerId: target, contentsId });
    });

    // A private tab's session is kept in memory only, and its visits are not
    // written anywhere either. The same goes for Claude tabs. Not even to retitle an entry made by another tab.
    if (contents.session.isPersistent()) {
      contents.on('did-navigate', (event, url) => {
        const title = contents.getTitle() || url;
        historyManager.add({ url, title });
      });
      contents.on('did-navigate-in-page', (event, url, isMainFrame) => {
        if (!isMainFrame) return; // a frame moving within itself is not a visit
        const title = contents.getTitle() || url;
        historyManager.add({ url, title });
      });
      contents.on('page-title-updated', (event, title) => {
        historyManager.setTitle(contents.getURL(), title);
      });
    }

    // Elements the filter lists hide. A user style sheet, so the page cannot override it.
    contents.on('dom-ready', () => {
      try {
        const u = new URL(contents.getURL());
        if (!/^https?:$/.test(u.protocol) || !shieldsEnabled || isPaused(pausedHosts, [u.hostname])) return;
        const css = filterLists.engine.cssFor(u.hostname);
        if (css) contents.insertCSS(css, { cssOrigin: 'user' }).catch(() => {});
      } catch {}
    });

    contents.on('did-finish-load', () => {
      try {
        const u = contents.getURL();
        if (u && (u.startsWith('http://') || u.startsWith('https://'))) {
          const host = new URL(u).hostname;
          const rules = shieldsManager.getZapperRulesForDomain(host);
          if (rules && rules.length > 0) {
            const css = `${rules.join(', ')} { display: none !important; visibility: hidden !important; }`;
            contents.insertCSS(css).catch(() => {});
          }
        }
      } catch {}
    });

    contents.on('context-menu', async (e, params) => {
      const menuTemplate = [];
      const hostWindow = windows.windowFor(contents);
      const sendToHost = (channel, payload) => windows.send(hostWindow, channel, payload);

      // 1. Link Context Actions (Bookmark link, open in new tab, copy address)
      // A website's link to one of the browser's own pages gets none of them
      if (params.linkURL && (!isAppAddress(params.linkURL) || isAppAddress(contents.getURL()))) {
        menuTemplate.push(
          {
            label: 'Open Link in New Tab',
            click: () => {
              sendToHost('open-link-new-tab', { url: params.linkURL, contentsId: contents.id });
            }
          },
          {
            label: '🔥 Open Link in Ephemeral Tab',
            click: () => {
              sendToHost('open-link-ephemeral', { url: params.linkURL });
            }
          },
          {
            label: '📦 Open Link in Container',
            submenu: containerManager.getAll().map(c => ({
              label: `${c.icon} ${c.name}`,
              click: () => {
                sendToHost('open-link-container', { url: params.linkURL, containerId: c.id });
              }
            }))
          },
          {
            label: '★ Bookmark Link',
            click: () => {
              sendToHost('bookmark-link', {
                url: params.linkURL,
                title: params.linkText || params.linkURL
              });
            }
          },
          {
            label: 'Copy Link Address',
            click: () => clipboard.writeText(params.linkURL)
          }
        );
      }

      // 2. Selection Context Actions (Research clips, markdown quote, copy)
      if (params.selectionText && params.selectionText.trim().length > 0) {
        if (menuTemplate.length > 0) menuTemplate.push({ type: 'separator' });

        const apps = appLinkInstance ? await appLinkInstance.list() : [];
        const runningLinked = apps.filter(a => a.running && a.linked);

        menuTemplate.push({
          label: 'Send Research Clip...',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => {
            sendToHost('open-clip-dialog', { selectedText: params.selectionText });
          }
        });

        menuTemplate.push({
          label: '📝 Append to Companion Rail',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => {
            sendToHost('companion-append-selection', { text: params.selectionText });
          }
        });

        if (runningLinked.length > 0) {
          runningLinked.forEach(a => {
            menuTemplate.push({
              label: `Send to ${a.name}`,
              click: () => {
                sendToHost('open-clip-dialog', {
                  selectedText: params.selectionText,
                  targetAppId: a.id
                });
              }
            });
          });
        }

        menuTemplate.push(
          {
            label: 'Copy as Markdown Quote',
            click: () => {
              sendToHost('copy-clip-as-markdown', { selectedText: params.selectionText });
            }
          },
          { type: 'separator' },
          { role: 'copy' }
        );
      }

      // 3. Editable Input Actions
      if (params.isEditable) {
        if (menuTemplate.length > 0) menuTemplate.push({ type: 'separator' });
        menuTemplate.push(
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' }
        );
      }

      // 4. General Page Navigation & Bookmark fallback
      if (!params.linkURL && (!params.selectionText || !params.selectionText.trim()) && !params.isEditable) {
        menuTemplate.push(
          {
            label: 'Back',
            enabled: contents.canGoBack(),
            click: () => contents.goBack()
          },
          {
            label: 'Forward',
            enabled: contents.canGoForward(),
            click: () => contents.goForward()
          },
          {
            label: 'Reload',
            click: () => contents.reload()
          },
          { type: 'separator' },
          {
            label: '📦 Reopen in Container',
            submenu: containerManager.getAll().map(c => ({
              label: `${c.icon} ${c.name}`,
              click: () => {
                sendToHost('tab-reopen-container', { containerId: c.id });
              }
            }))
          },
          {
            label: '🔥 Reopen in Ephemeral Session',
            click: () => {
              sendToHost('tab-reopen-ephemeral');
            }
          },
          { type: 'separator' },
          {
            label: '★ Bookmark This Page',
            accelerator: 'CmdOrCtrl+D',
            click: () => {
              sendToHost('bookmark-active-tab');
            }
          },
          {
            label: '📦 Save Page to Offline Archive',
            accelerator: 'CmdOrCtrl+S',
            click: () => {
              sendToHost('archive-active-page');
            }
          },
          {
            label: '⚡ Zap Element on Page...',
            click: () => {
              sendToHost('trigger-element-zapper');
            }
          },
          { type: 'separator' },
          {
            label: '✍️ Toggle Author Desk Companion Rail',
            accelerator: 'CmdOrCtrl+Shift+D',
            click: () => {
              sendToHost('companion-toggle-rail');
            }
          },
          {
            label: '🎙️ Grab Audio from Page (Audio Studio)...',
            accelerator: 'CmdOrCtrl+Shift+G',
            click: () => {
              sendToHost('audio-grabber-open');
            }
          }
        );
      }

      if (menuTemplate.length > 0) {
        const menu = Menu.buildFromTemplate(menuTemplate);
        menu.popup(hostWindow ? { window: hostWindow } : undefined);
      }
    });
  }
});

/**
 * Brings bookmarks and settings over from where earlier versions kept them. No
 * window opens until that has worked, so nothing looks lost. False means quit.
 */
async function bringStorageAcross() {
  const userData = app.getPath('userData');
  const storage = electronStorage({ BrowserWindow, session, userData, blankPage: BLANK_PAGE });
  for (;;) {
    try {
      const result = await moveWindowStorage({ userData, ...storage });
      if (result.state === 'copied') console.log(`[Recon] Moved ${result.items} stored settings to the app's new address.`);
      return true;
    } catch (err) {
      console.error('[Recon] Could not move the stored settings:', err.message);
      const { response } = await dialog.showMessageBox({
        type: 'error',
        message: 'Recon Browser couldn’t load your bookmarks and settings',
        detail: `Nothing has been deleted. ${err.message}`,
        buttons: ['Try again', 'Quit'],
        defaultId: 0,
        cancelId: 1
      });
      if (response === 1) return false;
    }
  }
}

// The hidden windows used while starting close before the first real one opens,
// which must not count as the last window closing
let starting = true;

const startup = app.whenReady().then(async () => {
  try {
    await migrationManager.runAuditAndMigrate();
  } catch (err) {
    console.warn('[Recon Migration] Startup audit warning:', err.message);
  }
  applyDohConfig();
  // What should have gone when the browser last closed goes now, if closing did not finish it
  try {
    if (historyManager.clearsOnExit()) historyManager.clear('all');
    else historyManager.prune();
    await clearSiteData(historyManager.getSettings().exit);
  } catch (err) {
    console.warn('[Recon History] Could not clear on start:', err.message);
  }
  setInterval(() => historyManager.prune(), 60 * 60 * 1000).unref();
  await initAppLink();
  // So Recon Towers apps list this one as installed even when it isn't running
  recordInstalled({ app, shared: sharedFolder({ home: app.getPath('home') }) });
  // Saved copies of the lists that are on, so the first page is already filtered
  filterLists.loadSaved();
  badSites.load();
  setupDefaultSession();
  downloads.attach(session.defaultSession);
  if (!await bringStorageAcross()) {
    app.quit();
    return;
  }
  // Before the first window, so a container's first page already uses its proxy
  await containerManager.applyAllProxies();
  // Does nothing unless the user turned Claude link on
  await localControl.start();
  buildMenu();
  const first = createWindow();
  while (sessionStore.waiting) createWindow(); // the other windows that were open
  sessionStore.start();
  starting = false;
  // A link or an HTML file the system started the browser with
  const asked = launchTargets(process.argv);
  if (asked.length) showTargets(first, asked, { fresh: true });
  filterLists.refreshStale();
  setInterval(() => filterLists.refreshStale(), 24 * 60 * 60 * 1000).unref();
  updateBadSiteLists();
  // Looks every hour whether a download is due. It does nothing while updating is off.
  setInterval(() => { if (badSites.isDue()) updateBadSiteLists(); }, 60 * 60 * 1000).unref();
  startUpdater();
  checkAppVersions().catch(() => {});
});

// Launched again while running: a link or file it names opens as a tab. Otherwise
// leave open windows alone and add one. Waiting on `startup` covers a second launch
// that arrives before the first has finished.
app.on('second-instance', (_event, argv, cwd) => {
  startup.then(() => openAsked(argv, cwd) || openWindow());
});

app.on('will-quit', async () => {
  localControl.shutdown(); // first and at once: its socket must not outlive the app
  sessionStore.write();
  if (historyManager.clearsOnExit()) {
    try {
      historyManager.clear('all');
    } catch {}
  }
  clearSiteData(historyManager.getSettings().exit).catch(() => {});
  if (appLinkInstance) {
    await appLinkInstance.stop();
    appLinkInstance = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !starting) app.quit();
});

app.on('activate', () => {
  startup.then(() => { if (windows.count === 0) openWindow(); });
});
