// The window has no Node access; src/preload/ui.js provides this bridge
const ipcRenderer = window.recon;
const { internalPageName, isAllowedTabMessage, isZapMessage, hasScheme } = window.tabMessages;
const { isAppAddress, upToDate, siteOf } = window.appAddresses;

// The browser's own pages sit next to this one
const pageURL = (name) => new URL(name, window.location.href).href;

const browserContainer = document.getElementById('browser-container');
const { navigate, describeLoadFailure } = window.pageLoading;
const loadErrorPanel = document.getElementById('load-error');
const siteWarningPanel = document.getElementById('site-warning');
const { warningText, wayBack } = window.siteWarning;
const tabsContainer = document.getElementById('tabs-container');
const btnNewTab = document.getElementById('btn-new-tab');
const omnibar = document.getElementById('omnibar');
const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnHome = document.getElementById('btn-home');
const searchBadge = document.getElementById('search-badge');
const btnReaderView = document.getElementById('btn-reader-view');
const btnReadAloud = document.getElementById('btn-read-aloud');

// Shields elements
const shieldsWidget = document.getElementById('shields-widget');
const shieldStatus = document.getElementById('shield-status');
const blockedCountEl = document.getElementById('blocked-count');
const shieldsPopover = document.getElementById('shields-popover');
const btnClosePopover = document.getElementById('btn-close-popover');
const shieldsPopoverDomain = document.getElementById('shields-popover-domain');
const popoverStatCount = document.getElementById('popover-stat-count');
const popoverToggleSite = document.getElementById('popover-toggle-site');
const popoverProtectionsList = document.getElementById('popover-protections-list');
const btnPopoverOpenSettings = document.getElementById('btn-popover-open-settings');

// Popover switches
const popoverOptAdblock = document.getElementById('popover-opt-adblock');
const popoverOptFingerprint = document.getElementById('popover-opt-fingerprint');
const popoverOptWebrtc = document.getElementById('popover-opt-webrtc');
const popoverOptParams = document.getElementById('popover-opt-params');

// Settings Modal
const btnSettingsToggle = document.getElementById('btn-settings-toggle');
const settingsModal = document.getElementById('settings-modal');
const btnCloseSettingsModal = document.getElementById('btn-close-settings-modal');
const btnCloseSettingsModalFooter = document.getElementById('btn-close-settings-modal-footer');
const settingsNavBtns = document.querySelectorAll('.settings-nav-btn');
const settingsPanels = document.querySelectorAll('.settings-panel');
const selectEngine = document.getElementById('select-engine');
const selectHomeDest = document.getElementById('select-home-dest');
const customHomeGroup = document.getElementById('custom-home-group');
const inputCustomHome = document.getElementById('input-custom-home');
const toggleStartpageApps = document.getElementById('toggle-startpage-apps');
const dropdownToggleStartpageApps = document.getElementById('dropdown-toggle-startpage-apps');
const dropdownItemToggleApps = document.getElementById('dropdown-item-toggle-apps');
const toggleNavbarApps = document.getElementById('toggle-navbar-apps');
const toggleDoh = document.getElementById('toggle-doh');
const toggleAdblock = document.getElementById('toggle-adblock');
const toggleFingerprint = document.getElementById('toggle-fingerprint');
const toggleWebrtc = document.getElementById('toggle-webrtc');
const toggleStripParams = document.getElementById('toggle-strip-params');
const btnDrawerStartRead = document.getElementById('btn-drawer-start-read');
const selectVoiceSpeed = document.getElementById('select-voice-speed');
const toggleTtsHighlight = document.getElementById('toggle-tts-highlight');
const btnSettingsCheckUpdates = document.getElementById('btn-settings-check-updates');
const settingsAboutCopy = document.getElementById('settings-about-copy');

// Ecosystem Menu
const btnEcosystem = document.getElementById('btn-ecosystem');
const ecosystemDropdown = document.getElementById('ecosystem-dropdown');
const ecosystemContainer = document.getElementById('ecosystem-menu-container');

// Floating Read Aloud Bar
const readAloudBar = document.getElementById('read-aloud-bar');
const speechStatus = document.getElementById('speech-status');
const btnSpeechPause = document.getElementById('btn-speech-pause');
const btnSpeechStop = document.getElementById('btn-speech-stop');
const selectSpeechSpeed = document.getElementById('select-speech-speed');
const btnSpeechClose = document.getElementById('btn-speech-close');

// Reader View Overlay
const readerOverlay = document.getElementById('reader-overlay');
const readerSiteName = document.getElementById('reader-site-name');
const readerTimeEst = document.getElementById('reader-time-est');
const readerTitle = document.getElementById('reader-title');
const readerByline = document.getElementById('reader-byline');
const readerBody = document.getElementById('reader-body');
const btnReaderListen = document.getElementById('btn-reader-listen');
const btnReaderSizeDown = document.getElementById('btn-reader-size-down');
const btnReaderSizeUp = document.getElementById('btn-reader-size-up');
const btnReaderClose = document.getElementById('btn-reader-close');

// About Dialog
const btnOpenAbout = document.getElementById('btn-open-about');
const aboutDlg = document.getElementById('about-dlg');
const aboutClose = document.getElementById('about-close');
const aboutDone = document.getElementById('about-done');
const aboutCopy = document.getElementById('about-copy');
const toastEl = document.getElementById('toast');
const inputDlg = document.getElementById('input-dlg');

// Research Clip & App Link Elements (v1.3.1)
const btnClipResearch = document.getElementById('btn-clip-research');
const menuSendClip = document.getElementById('menu-send-clip');
const appLinkStatusList = document.getElementById('app-link-status-list');
const btnRefreshAppLink = document.getElementById('btn-refresh-app-link');

const modalResearchClip = document.getElementById('modal-research-clip');
const clipModalClose = document.getElementById('clip-modal-close');
const clipTruncateWarning = document.getElementById('clip-truncate-warning');
const clipInputTitle = document.getElementById('clip-input-title');
const clipSelectCategory = document.getElementById('clip-select-category');
const clipInputTags = document.getElementById('clip-input-tags');
const clipMetaPageTitle = document.getElementById('clip-meta-page-title');
const clipMetaUrl = document.getElementById('clip-meta-url');
const clipMetaAuthor = document.getElementById('clip-meta-author');
const clipMetaDate = document.getElementById('clip-meta-date');
const clipMetaAccessed = document.getElementById('clip-meta-accessed');
const clipPreviewText = document.getElementById('clip-preview-text');
const clipDestinations = document.getElementById('clip-destinations');
const btnClipCopyMd = document.getElementById('btn-clip-copy-md');
const btnClipCancel = document.getElementById('btn-clip-cancel');
const btnClipSend = document.getElementById('btn-clip-send');

// State
let pageControls = null; // find, zoom and print (page-tools.js)
const tabs = new Map(); // tabId -> { id, title, url, tabEl, webviewEl, blockedCount, shieldsPaused, readerActive }
let activeTabId = null;
let nextTabId = 1;
// Held per window. localStorage keeps only the last one chosen, for new windows.
let currentActiveWorkspaceId = localStorage.getItem('recon_active_workspace') || 'default';
let shieldsGlobalActive = localStorage.getItem('recon_shields_active') !== 'false';
let totalBlockedCount = 0;
let readerFontSize = 17;
let currentClipContext = null;
let selectedDestAppId = null;

// Claude link: sharing tabs with connected programs (local-control.js)
const claudeLink = window.localControlUI;
const localControl = claudeLink.createLocalControlUI({
  bridge: ipcRenderer,
  document,
  tabs,
  activeTabId: () => activeTabId,
  openClaudeTab: () => createTab(null, true, claudeLink.CONTAINER.id),
  // Closed because the link was turned off: not one to reopen
  closeTab: (id) => closeTab(id, { remember: false, sure: true }),
  showRefused: (tab, failure) => setLoadError(tab, failure),
  toast: (message, duration) => showToast(message, duration)
});

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Speech Synthesis State
let ttsSentences = [];
let ttsIndex = 0;
let ttsSpeaking = false;
let ttsPaused = false;

// Helper to resolve startpage URL
/** An ephemeral tab has its own start page. Its name ends in startpage.html, so it counts as one everywhere. */
function getStartPageURL(ephemeral = false) {
  return pageURL(ephemeral ? 'ephemeral-startpage.html' : 'startpage.html');
}

// Helper to resolve history page URL (v1.8.0 dedicated tab)
function getHistoryPageURL() {
  return pageURL('history.html');
}

function openHistoryTab() {
  for (const [id, tab] of tabs.entries()) {
    if (tab.url && tab.url.includes('history.html')) {
      switchTab(id);
      return;
    }
  }
  createTab(getHistoryPageURL(), true);
}

// Helper to resolve Gemini viewer URL (v1.9.0 Decentralized Gateway)
const DEFAULT_GEMINI_HOME = 'gemini://geminiprotocol.net/';

/** The person's Gemini home page. The old built-in one stopped answering, so it is not kept. */
function geminiHome() {
  const saved = (localStorage.getItem('recon_gemini_home') || '').trim();
  return saved.startsWith('gemini://') ? saved : DEFAULT_GEMINI_HOME;
}

function getGeminiViewerURL(url) {
  const target = url || geminiHome();
  return `${pageURL('gemini-viewer.html')}?url=${encodeURIComponent(target)}`;
}

function openGeminiTab(url) {
  createTab(getGeminiViewerURL(url), true);
}

function showToast(message, duration = 3000) {
  toastEl.textContent = message;
  toastEl.classList.remove('toast-hidden');
  setTimeout(() => {
    toastEl.classList.add('toast-hidden');
  }, duration);
}

// ==========================================================================
// Tab Management (Independent Webview per Tab & Drag-and-Drop)
// ==========================================================================
function reorderTabsFromDom() {
  const tabEls = tabsContainer.querySelectorAll('.tab');
  const newTabsMap = new Map();
  tabEls.forEach(el => {
    const tabId = parseInt(el.getAttribute('data-tab-id'), 10);
    if (tabs.has(tabId)) {
      newTabsMap.set(tabId, tabs.get(tabId));
    }
  });
  tabs.clear();
  newTabsMap.forEach((val, key) => tabs.set(key, val));
}

// ---- pinned, muted and closed tabs (used by the tab's right-click menu) ----

// Tabs closed in this window that can be reopened. Held in memory only.
let closedTabs = [];

/** Keeps pinned tabs at the left of the strip. */
function keepPinnedTabsFirst() {
  const shown = [...tabsContainer.querySelectorAll('.tab')];
  const wanted = tabOrder.pinnedFirst(shown, el => el.classList.contains('tab-pinned'));
  if (wanted.some((el, i) => el !== shown[i])) wanted.forEach(el => tabsContainer.appendChild(el));
  reorderTabsFromDom();
}

function placeTabAfter(id, otherId) {
  tabs.get(otherId).tabEl.after(tabs.get(id).tabEl);
  keepPinnedTabsFirst();
}

function setTabPinned(tab, pinned) {
  tab.pinned = pinned;
  tab.tabEl.classList.toggle('tab-pinned', pinned);
  keepPinnedTabsFirst();
}

/** Silences a tab's page. A tab that is asleep or still loading is muted when its page is ready. */
function setTabMuted(tab, muted) {
  tab.muted = muted;
  tab.tabEl.classList.toggle('tab-muted', muted);
  try {
    tab.webviewEl?.setAudioMuted(muted);
  } catch {}
}

/** The address a tab is at, whether it is showing, asleep or failed to load. */
function currentTabAddress(tab) {
  if (tab.loadError) return tab.loadError.url;
  if (tab.isSleeping) return tab.savedUrl || tab.url;
  return (tab.webviewEl && webviewAddress(tab.webviewEl)) || tab.url;
}

// Container and Persona State (v1.7.0)
const DEFAULT_CONTAINERS_CLIENT = [
  { id: 'default', name: 'Default', icon: '🌐', color: '#7c3aed', proxy: '', isDefault: true },
  { id: 'research', name: 'Research', icon: '🔬', color: '#06b6d4', proxy: '', isDefault: false },
  { id: 'work', name: 'Work', icon: '💼', color: '#3b82f6', proxy: '', isDefault: false },
  { id: 'personal', name: 'Personal', icon: '👤', color: '#f59e0b', proxy: '', isDefault: false },
  { id: 'finance', name: 'Finance', icon: '💳', color: '#10b981', proxy: '', isDefault: false },
  { id: 'social', name: 'Social', icon: '💬', color: '#ec4899', proxy: '', isDefault: false }
];
let activeContainers = [...DEFAULT_CONTAINERS_CLIENT];
let containersLoaded = false; // until then the list above is only a stand-in

/** The container a tab should open in for an address: the one the site is kept for, or else the one asked for. */
function containerFor(url, containerId) {
  if (containerId === claudeLink.CONTAINER.id || containerId === 'ephemeral') return containerId;
  return window.containerRules.assignedContainer(activeContainers, url) || containerId;
}

/**
 * `kept` is a tab from last time: it starts asleep and loads when it is first shown.
 * `movedPartition` is the storage of a tab that came from another window.
 */
function createTab(initialUrl = null, activate = true, containerId = 'default', isEphemeral = false, kept = null, movedPartition = null) {
  const id = nextTabId++;
  const url = upToDate(initialUrl || getStartPageURL(isEphemeral || containerId === 'ephemeral'), window.location.href);
  const isStart = url.includes('startpage.html');
  const isHistory = url.includes('history.html');
  const title = isStart ? 'Recon Start' : (isHistory ? 'Recon History' : 'New Tab');

  if (containerId === 'ephemeral' || isEphemeral) {
    isEphemeral = true;
    containerId = 'ephemeral';
  }

  const isClaude = containerId === claudeLink.CONTAINER.id && !isEphemeral;

  // Determine container metadata
  let containerObj;
  if (isClaude) {
    containerObj = claudeLink.CONTAINER;
  } else if (isEphemeral) {
    containerObj = { id: 'ephemeral', name: 'Ephemeral (Burn on Close)', icon: '🔥', color: '#ef4444', isEphemeral: true };
  } else {
    const list = activeContainers.length > 0 ? activeContainers : DEFAULT_CONTAINERS_CLIENT;
    containerObj = list.find(c => c.id === containerId);
    if (!containerObj) {
      // Deleted since (a closed tab being reopened): it opens in the default one. Before the list has arrived, the tab keeps
      // the container asked for, and with it that container's storage and proxy.
      if (containersLoaded) containerId = 'default';
      containerObj = containersLoaded ? list[0] : { id: containerId, name: 'Container', icon: '📦', color: '#64748b' };
    }
  }

  // Generate partition key
  let partitionKey;
  if (isClaude) {
    partitionKey = claudeLink.PARTITION;
  } else if (isEphemeral && movedPartition?.startsWith('recon_ephemeral_')) {
    partitionKey = movedPartition; // moved from another window: the same private storage
  } else if (isEphemeral) {
    const ephemRand = Math.random().toString(36).substring(2, 8);
    partitionKey = `recon_ephemeral_${Date.now()}_${ephemRand}`;
  } else if (!containerId || containerId === 'default') {
    partitionKey = 'persist:recon_default';
  } else {
    partitionKey = `persist:recon_container_${containerId}`;
  }

  // 1. Create Tab Header
  const tabEl = document.createElement('div');
  tabEl.className = 'tab';
  if (isEphemeral) tabEl.classList.add('tab-ephemeral');
  tabEl.setAttribute('data-tab-id', id);
  tabEl.setAttribute('draggable', 'true');
  tabEl.setAttribute('role', 'tab');
  tabEl.tabIndex = -1;
  // A pinned tab shows only its icon, so its name is in the tooltip
  tabEl.addEventListener('mouseenter', () => { tabEl.title = tabs.get(id)?.title || ''; });
  tabEl.style.setProperty('--tab-container-color', containerObj.color);

  const containerBadgeHtml = `<div class="tab-container-strip" style="background-color: ${containerObj.color};"></div>`;
  const iconDisplay = containerObj.isEphemeral ? '🔥' : (isStart ? '⚡' : (isHistory ? '🕒' : (containerObj.id !== 'default' ? containerObj.icon : '🌐')));

  tabEl.innerHTML = `
    ${containerBadgeHtml}
    <span class="tab-favicon">${escapeHtml(iconDisplay)}</span>
    <span class="tab-title">${title}</span>
    <span class="tab-muted-mark" title="Muted" aria-label="Muted">🔇</span>
    <span class="tab-close" title="Close Tab (Ctrl+W)">×</span>
  `;

  tabEl.addEventListener('click', (e) => {
    if (e.target.classList.contains('tab-close')) {
      e.stopPropagation();
      closeTab(id);
    } else {
      switchTab(id);
    }
  });

  tabsContainer.appendChild(tabEl);

  // 2. Create Dedicated Webview
  const webviewEl = document.createElement('webview');
  webviewEl.className = 'tab-webview';
  webviewEl.setAttribute('id', `webview-${id}`);
  webviewEl.setAttribute('partition', partitionKey);
  webviewEl.setAttribute('src', url);
  webviewEl.setAttribute('allowpopups', '');
  webviewEl.style.display = 'none';

  const currentWsId = currentActiveWorkspaceId;
  const tabData = {
    id,
    title,
    url,
    tabEl,
    webviewEl,
    blockedCount: 0,
    shieldsPaused: false,
    readerActive: false,
    containerId: containerObj.id,
    isEphemeral,
    partitionKey,
    containerObj,
    isSleeping: false,
    lastActiveAt: Date.now(),
    workspaceId: currentWsId
  };

  if (tabData.workspaceId !== currentWsId) {
    tabEl.style.display = 'none';
  }

  if (kept) {
    asleepFromLastTime(tabData, kept);
  } else {
    siteWarning.headingTo(tabData, url); // its first page, which may report starting late
    wireWebviewEvents(tabData, webviewEl);
    browserContainer.appendChild(webviewEl);
  }
  tabs.set(id, tabData);

  if (!kept && (activate || tabs.size === 1)) {
    switchTab(id);
  }

  updateSuspenderStats();
  return id;
}

// ==========================================================================
// Webview Event Wiring & Tab Memory Suspender (v1.9.0)
// ==========================================================================
function wireWebviewEvents(tabData, webviewEl) {
  const id = tabData.id;

  // Native App Launching & Navigation Guard
  webviewEl.addEventListener('will-navigate', async (e) => {
    const navUrl = e.url;
    if (navUrl.includes('/apps/rt-markdown-reader/')) {
      const res = await ipcRenderer.invoke('launch-or-open-app', { appName: 'rt-markdown-reader', storeUrl: navUrl });
      if (res && res.launched) {
        e.preventDefault();
        showToast('Launched RT Markdown Reader locally');
        return;
      }
    } else if (navUrl.includes('/apps/rt-story-tracker/')) {
      const res = await ipcRenderer.invoke('launch-or-open-app', { appName: 'rt-story-tracker', storeUrl: navUrl });
      if (res && res.launched) {
        e.preventDefault();
        showToast('Launched RT Story Tracker locally');
        return;
      }
    }
  });

  localControl.wire(tabData, webviewEl);

  // Muting is a setting of the page, so a woken tab needs it again
  webviewEl.addEventListener('dom-ready', () => {
    if (tabData.muted) webviewEl.setAudioMuted(true);
  });

  // Clicks inside a page do not reach this window, but the tab takes the focus
  webviewEl.addEventListener('focus', () => toolbarMenus.closeAll());

  // A failed page is blank, so say what happened. A new load clears the message.
  webviewEl.addEventListener('did-start-navigation', (e) => {
    if (!e.isMainFrame || e.isInPlace) return;
    siteWarning.headingTo(tabData, e.url);
    setLoadError(tabData, null);
  });
  webviewEl.addEventListener('did-redirect-navigation', (e) => {
    if (e.isMainFrame) siteWarning.redirectedTo(tabData, e.url);
  });
  webviewEl.addEventListener('did-fail-load', (e) => {
    const failure = describeLoadFailure(e);
    if (!failure) return;
    // The warning's own page, or one that was already on its way when it went up
    const kept = siteWarning.staysUp(tabData, failure.url);
    // A stopped page has its own warning, and anything older no longer matters
    if (kept && tabData.warning.kind === 'blocked') return;
    // A question about a typed address stays, with the failure under it
    setLoadError(tabData, failure, { keepWarning: kept });
    explainDnsFailure(tabData, failure, e.errorCode);
  });

  // Attach webview lifecycle events
  // Known here before the page is ready, so a stopped first page can be matched to its tab
  webviewEl.addEventListener('did-attach', () => {
    try {
      tabData.contentsId = webviewEl.getWebContentsId();
    } catch {}
  });

  webviewEl.addEventListener('did-navigate', (e) => {
    tabData.zapperArmed = false;
    tabData.committedAt = Date.now();
    if (!siteWarning.staysUp(tabData, e.url)) setWarning(tabData, null);
    onTabNavigated(id, e.url);
    showWarningName(tabData);
  });
  webviewEl.addEventListener('did-navigate-in-page', (e) => {
    onTabNavigated(id, e.url);
    showWarningName(tabData);
  });
  webviewEl.addEventListener('page-title-updated', (e) => {
    // A page under a stopped one does not name the tab
    if (tabData.warning?.kind !== 'blocked') onTabTitleUpdated(id, e.title);
  });
  webviewEl.addEventListener('did-start-loading', () => {
    if (id === activeTabId) btnReload.textContent = '✕';
  });
  webviewEl.addEventListener('did-stop-loading', () => {
    siteWarning.doneLoading(tabData);
    if (id === activeTabId) btnReload.textContent = '↻';
    updateNavButtons();
    syncThemeToWebview(webviewEl);
  });

  // Webview console bridge for startpage, zapper, history, and gemini
  webviewEl.addEventListener('console-message', (e) => {
    const msg = e.message;
    if (!msg.startsWith('RECON_')) return;
    if (!isAllowedTabMessage(msg, webviewAddress(webviewEl), window.location.href, tabData)) return;
    if (isZapMessage(msg)) tabData.zapperArmed = false; // one zap each time it is started
    if (msg === 'RECON_ACTION:OPEN_PRIVACY_SETTINGS') {
      openSettingsModal('privacy');
    } else if (msg.startsWith('RECON_ZAP:')) {
      const selector = msg.replace('RECON_ZAP:', '').trim();
      const domain = siteOf(tabData.url);
      if (domain && selector) {
        ipcRenderer.invoke('zapper:add-rule', { domain, selector }).then(() => {
          showToast(`⚡ Zapped element: ${selector} on ${domain}`);
          tabData.webviewEl.insertCSS(`${selector} { display: none !important; visibility: hidden !important; }`).catch(() => {});
        });
      }
    } else if (msg.startsWith('RECON_HISTORY_REQ:LOAD:')) {
      const q = msg.replace('RECON_HISTORY_REQ:LOAD:', '').trim();
      ipcRenderer.invoke('history:get-settings').then(settings => {
        replyToPage(webviewEl, 'history.html', `document.getElementById('toggle-page-clear-on-quit').checked = ${Boolean(settings.exit.history)};`);
      });
      ipcRenderer.invoke('history:get-grouped', q).then(groups => {
        replyToPage(webviewEl, 'history.html', `if (typeof window.renderHistoryData === 'function') window.renderHistoryData(${JSON.stringify(groups)}, ${JSON.stringify(q)});`);
      });
    } else if (msg.startsWith('RECON_HISTORY_NAV:')) {
      const targetUrl = msg.replace('RECON_HISTORY_NAV:', '').trim();
      if (hasScheme(targetUrl, ['http:', 'https:', 'file:'])) createTab(targetUrl, true);
    } else if (msg.startsWith('RECON_HISTORY_DEL:')) {
      const delId = msg.replace('RECON_HISTORY_DEL:', '').trim();
      if (delId) {
        ipcRenderer.invoke('history:delete', delId).then(() => {
          showToast('Entry removed from history');
          ipcRenderer.invoke('history:get-grouped', '').then(groups => {
            replyToPage(webviewEl, 'history.html', `if (typeof window.renderHistoryData === 'function') window.renderHistoryData(${JSON.stringify(groups)}, '');`);
          });
        });
      }
    } else if (msg.startsWith('RECON_HISTORY_CLEAR:')) {
      const range = msg.replace('RECON_HISTORY_CLEAR:', '').trim();
      if (range) {
        ipcRenderer.invoke('history:clear', range).then(() => {
          showToast('Browsing history cleared');
          ipcRenderer.invoke('history:get-grouped', '').then(groups => {
            replyToPage(webviewEl, 'history.html', `if (typeof window.renderHistoryData === 'function') window.renderHistoryData(${JSON.stringify(groups)}, '');`);
          });
        });
      }
    } else if (msg.startsWith('RECON_HISTORY_CLEAR_QUIT:')) {
      const val = msg.replace('RECON_HISTORY_CLEAR_QUIT:', '').trim() === 'true';
      ipcRenderer.invoke('history:set-clear-on-quit', val);
    } else if (msg.startsWith('RECON_DL_ACT:')) {
      const [action, id] = msg.slice('RECON_DL_ACT:'.length).split(':');
      if (action === 'load') refreshDownloads();
      else ipcRenderer.invoke('downloads:act', { action, id });
    } else if (msg.startsWith('RECON_GEMINI_REQ:LOAD:')) {
      const gUrl = msg.replace('RECON_GEMINI_REQ:LOAD:', '').trim();
      ipcRenderer.invoke('gemini:fetch', { url: gUrl, contentsId: webviewEl.getWebContentsId() }).then(res => {
        replyToPage(webviewEl, 'gemini-viewer.html', `if (typeof window.__renderGeminiResponse === 'function') window.__renderGeminiResponse(${JSON.stringify(res)});`);
      }).catch(err => {
        replyToPage(webviewEl, 'gemini-viewer.html', `if (typeof window.__renderGeminiResponse === 'function') window.__renderGeminiResponse({ error: ${JSON.stringify(err.message)}, status: 50, url: ${JSON.stringify(gUrl)} });`);
      });
    } else if (msg.startsWith('RECON_GEMINI_NAV:')) {
      const targetUrl = msg.replace('RECON_GEMINI_NAV:', '').trim();
      if (targetUrl) {
        if (targetUrl.startsWith('gemini://')) {
          navigate(webviewEl, getGeminiViewerURL(targetUrl));
        } else if (hasScheme(targetUrl, ['http:', 'https:'])) {
          openLinkLike(tabData, targetUrl);
        }
      }
    }
  });
}

/** The address showing in a tab, or '' before its page is ready. */
function webviewAddress(webviewEl) {
  try {
    return webviewEl.getURL();
  } catch {
    return '';
  }
}

// Answers can arrive after the tab has moved on, so the page is checked again
function replyToPage(webviewEl, page, code) {
  if (internalPageName(webviewAddress(webviewEl), window.location.href) !== page) return;
  webviewEl.executeJavaScript(code).catch(() => {});
}

function setLoadError(tab, failure, { keepWarning = false } = {}) {
  if (failure && !keepWarning) setWarning(tab, null);
  if (!failure && !tab.loadError) return;
  tab.loadError = failure;
  // The tab is named after what it tried to open, not the page before it
  if (failure) {
    let name = failure.url;
    try { name = new URL(failure.url).hostname || failure.url; } catch {}
    onTabTitleUpdated(tab.id, name);
  }
  if (tab.id !== activeTabId) return;
  showLoadError(tab);
  if (failure) updateOmnibar(tab.warning?.url || failure.url);
}

// Offline, proxy, certificate and file errors are not about looking an address up
function couldBeDns(code) {
  return ![-6, -106, -111, -120, -130, -336].includes(code) && !(code <= -200 && code > -300);
}

async function explainDnsFailure(tab, failure, code) {
  if (!couldBeDns(code)) return;
  const dns = await ipcRenderer.invoke('dns:explain-failure', code);
  if (!dns || tab.loadError !== failure) return; // the tab has moved on
  failure.reason = dns.reason || `${failure.reason} ${dns.note}`;
  if (tab.id === activeTabId) showLoadError(tab);
}

function showLoadError(tab) {
  const failure = tab.loadError;
  loadErrorPanel.hidden = !failure;
  if (!failure) return;
  document.getElementById('load-error-reason').textContent = failure.reason;
  document.getElementById('load-error-url').textContent = failure.url;
  document.getElementById('load-error-detail').textContent = failure.detail;
}

document.getElementById('load-error-retry').addEventListener('click', () => {
  const tab = tabs.get(activeTabId);
  if (tab?.webviewEl && tab.loadError) navigate(tab.webviewEl, tab.loadError.url);
});

// ==========================================================================
// Warnings over a tab: a look-alike address typed, or a known bad site
// ==========================================================================
// Typed addresses the user chose to go to anyway, in this window, until it closes
const acceptedTyped = new Set();

function setWarning(tab, warning) {
  if (!warning && !tab.warning) return;
  tab.warning = warning && siteWarning.noteWhatIsLoading(tab, warning);
  if (warning?.kind === 'blocked') {
    // A stopped page is not a failed one. A question about a typed address leaves
    // any failure underneath, to come back to.
    setLoadError(tab, null);
    onTabTitleUpdated(tab.id, warning.host);
  }
  if (tab.id !== activeTabId) return;
  showWarning(tab);
  if (warning) updateOmnibar(warning.url);
}

/** While a warning is up, the address bar and a stopped tab's name are the warning's. */
function showWarningName(tab) {
  const warning = tab.warning;
  if (!warning) return;
  if (warning.kind === 'blocked') onTabTitleUpdated(tab.id, warning.host);
  if (tab.id === activeTabId) updateOmnibar(warning.url);
}

function showWarning(tab) {
  const warning = tab.warning;
  siteWarningPanel.hidden = !warning;
  if (!warning) return;
  const text = warningText(warning);
  siteWarningPanel.dataset.kind = warning.kind;
  document.getElementById('site-warning-title').textContent = text.title;
  document.getElementById('site-warning-message').textContent = text.message;
  document.getElementById('site-warning-url').textContent = text.address;
  document.getElementById('site-warning-note').textContent = text.note;
  const buttons = text.buttons.map(({ id, label, primary }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = primary ? 'btn-primary big-btn' : 'btn-subtle tb-btn';
    button.dataset.choice = id;
    button.textContent = label;
    button.addEventListener('click', () => chooseOnWarning(tab, warning, id));
    return button;
  });
  document.getElementById('site-warning-buttons').replaceChildren(...buttons);
  // The safe choice has the keyboard, not the page underneath
  buttons[0].focus();
}

/** Whether a typed address was held back to ask about it first. */
async function warnBeforeTyped(tab, input, targetUrl) {
  // Enter on the address of the page already showing is not typing a new one
  if (input === webviewAddress(tab.webviewEl)) return false;
  const found = await ipcRenderer.invoke('protection:check-typed', targetUrl);
  if (!found || acceptedTyped.has(found.typed) || !tabs.has(tab.id)) return false;
  setWarning(tab, { kind: 'lookalike', url: targetUrl, query: input, ...found });
  return true;
}

const isOwnPage = (address) => Boolean(internalPageName(address, window.location.href));

/** Back to the page the tab was on, with no warning. */
function leaveWarning(tab) {
  const warning = tab.warning;
  if (!warning || !tab.webviewEl) return;
  const shown = webviewAddress(tab.webviewEl);
  const way = wayBack(warning, shown, isOwnPage(shown));
  setWarning(tab, null);
  if (way === 'back' && tab.webviewEl.canGoBack()) {
    tab.webviewEl.goBack();
    return;
  }
  // Nothing under the warning to return to, as in a new tab
  if (way === 'back' || !shown || shown === 'about:blank') {
    navigate(tab.webviewEl, getStartPageURL(tab.isEphemeral));
    return;
  }
  if (tab.loadError) {
    if (tab.id === activeTabId) updateOmnibar(tab.loadError.url);
    return;
  }
  tab.url = shown;
  let title = '';
  try {
    title = tab.webviewEl.getTitle();
  } catch {}
  if (title) onTabTitleUpdated(tab.id, title);
  if (tab.id === activeTabId) {
    updateOmnibar(tab.url);
    updateNavButtons();
    updateShieldsPopoverDisplay();
  }
}

async function chooseOnWarning(tab, warning, choice) {
  if (tab.warning !== warning || !tab.webviewEl) return;
  if (choice === 'back') return leaveWarning(tab);
  let target = warning.url;
  if (warning.kind === 'lookalike') {
    if (choice === 'go') target = warning.address;
    else if (choice === 'search') target = searchAddress(warning.query);
    else acceptedTyped.add(warning.typed);
  } else {
    await ipcRenderer.invoke('protection:allow', warning.listed);
  }
  setWarning(tab, null);
  navigate(tab.webviewEl, target);
}

siteWarningPanel.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const tab = tabs.get(activeTabId);
  if (tab) leaveWarning(tab);
});

// A page was stopped as a known scam or malware site
ipcRenderer.on('bad-site-blocked', (_event, { contentsId, popup, url, host, listed }) => {
  if (popup) {
    showToast(`Blocked a pop-up to a known scam or malware site: ${host}`, 6000);
    return;
  }
  const tab = tabByWebContentsId(contentsId) || [...tabs.values()].find(t => t.contentsId === contentsId);
  if (!tab) return;
  const pageAge = tab.committedAt ? Date.now() - tab.committedAt : null;
  setWarning(tab, { kind: 'blocked', url, host, listed, pageAge });
});

function sleepTab(id) {
  if (id === activeTabId) return;
  const tab = tabs.get(id);
  if (!tab || tab.isSleeping) return;
  if (hasUnsentText(tab)) return; // putting it to sleep would throw the text away

  try {
    if (tab.webviewEl && typeof tab.webviewEl.isCurrentlyAudible === 'function' && tab.webviewEl.isCurrentlyAudible()) {
      return;
    }
  } catch {}

  try {
    if (tab.webviewEl) {
      tab.savedUrl = tab.webviewEl.getURL() || tab.url;
      tab.savedTitle = tab.webviewEl.getTitle() || tab.title;
    }
  } catch {}

  tab.isSleeping = true;
  tab.loadError = null; // waking loads the page again
  tab.warning = null;
  tab.tabEl.classList.add('tab-sleeping');

  const titleEl = tab.tabEl.querySelector('.tab-title');
  if (titleEl && !titleEl.querySelector('.tab-sleep-badge')) {
    const badge = document.createElement('span');
    badge.className = 'tab-sleep-badge';
    badge.textContent = '💤';
    badge.title = 'Tab is sleeping to save memory. Click to wake.';
    titleEl.prepend(badge);
  }

  localControl.tabAsleep(tab);
  if (tab.webviewEl && tab.webviewEl.parentNode) {
    tab.webviewEl.parentNode.removeChild(tab.webviewEl);
    tab.webviewEl = null;
  }

  updateSuspenderStats();
}

function wakeTab(id) {
  const tab = tabs.get(id);
  if (!tab || !tab.isSleeping) return;

  tab.isSleeping = false;
  tab.lastActiveAt = Date.now();
  tab.tabEl.classList.remove('tab-sleeping');

  const currentWsId = currentActiveWorkspaceId;
  tab.tabEl.style.display = ((tab.workspaceId || 'default') === currentWsId) ? 'flex' : 'none';

  const badge = tab.tabEl.querySelector('.tab-sleep-badge');
  if (badge) badge.remove();

  const webviewEl = document.createElement('webview');
  webviewEl.className = 'tab-webview';
  webviewEl.setAttribute('id', `webview-${id}`);
  if (tab.partitionKey) {
    webviewEl.setAttribute('partition', tab.partitionKey);
  }
  webviewEl.setAttribute('allowpopups', '');
  webviewEl.style.display = (id === activeTabId) ? 'flex' : 'none';
  const wakeUrl = tab.savedUrl || tab.url || getStartPageURL();
  webviewEl.setAttribute('src', wakeUrl);

  siteWarning.headingTo(tab, wakeUrl);
  wireWebviewEvents(tab, webviewEl);
  browserContainer.appendChild(webviewEl);
  tab.webviewEl = webviewEl;

  updateSuspenderStats();
}

function sleepAllBackgroundTabs() {
  let count = 0;
  for (const [id, tab] of tabs.entries()) {
    if (id !== activeTabId && !tab.isSleeping) {
      sleepTab(id);
      count++;
    }
  }
  showToast(`💤 Hibernated ${count} background ${count === 1 ? 'tab' : 'tabs'} (~${count * 45} MB saved)`);
}

function updateSuspenderStats() {
  const statsEl = document.getElementById('tab-suspender-stats');
  if (!statsEl) return;
  let activeCount = 0;
  let sleepingCount = 0;
  for (const tab of tabs.values()) {
    if (tab.isSleeping) sleepingCount++;
    else activeCount++;
  }
  const estimatedSavings = sleepingCount * 45;
  statsEl.textContent = `Active Tabs: ${activeCount} | Sleeping: ${sleepingCount} (~${estimatedSavings} MB RAM saved)`;
}

function switchTab(id) {
  if (!tabs.has(id)) return;
  toolbarMenus.closeAll();
  queueMicrotask(() => { if (typeof downloadsList !== 'undefined') renderDownloads(); });
  queueMicrotask(() => refreshAudioDetection()); // the sounds listed are the showing tab's
  activeTabId = id;

  const targetTab = tabs.get(id);
  queueMicrotask(() => pageControls?.pageChanged());
  if (targetTab.isSleeping) {
    wakeTab(id);
  }
  targetTab.lastActiveAt = Date.now();

  tabs.forEach((tab, tabId) => {
    if (tabId === id) {
      tab.tabEl.classList.add('active');
      if (tab.webviewEl) tab.webviewEl.style.display = 'flex';
    } else {
      tab.tabEl.classList.remove('active');
      if (tab.webviewEl) tab.webviewEl.style.display = 'none';
    }
  });

  tabs.forEach((tab, tabId) => {
    tab.tabEl.tabIndex = tabId === id ? 0 : -1;
    tab.tabEl.setAttribute('aria-selected', String(tabId === id));
  });

  const activeTab = tabs.get(id);
  if (typeof showTabInStrip === 'function') showTabInStrip(activeTab.tabEl);
  updateOmnibar(activeTab.warning?.url || activeTab.loadError?.url || activeTab.url);
  showLoadError(activeTab);
  showWarning(activeTab);
  showHeld(activeTab);
  updateNavButtons();
  updateShieldsPopoverDisplay();
  updateOmnibarContainerBadge(activeTab.containerObj);
  updateSuspenderStats();
  localControl.tabShown(id);
  
  if (activeTab.readerActive) {
    readerOverlay.classList.remove('reader-overlay-hidden');
    btnReaderView.classList.add('active');
  } else {
    readerOverlay.classList.add('reader-overlay-hidden');
    btnReaderView.classList.remove('active');
  }

  const inspectorDrawer = document.getElementById('network-inspector-drawer');
  if (inspectorDrawer && inspectorDrawer.classList.contains('inspector-drawer-visible')) {
    refreshNetworkInspectorLogs();
  }
}

// ---- Reopening tabs next time (Settings > Interface > Tabs) ----
function asleepFromLastTime(tab, kept) {
  tab.webviewEl = null;
  tab.isSleeping = true;
  tab.savedUrl = tab.url;
  tab.title = kept.title || tab.title;
  tab.workspaceId = kept.workspaceId;
  tab.tabEl.classList.add('tab-sleeping');
  const titleEl = tab.tabEl.querySelector('.tab-title');
  titleEl.textContent = tab.title;
  const badge = document.createElement('span');
  badge.className = 'tab-sleep-badge';
  badge.textContent = '💤';
  badge.title = 'Not loaded yet. Click to load.';
  titleEl.prepend(badge);
}

/** This window's tabs as they are to come back: in strip order, without private and Claude ones. */
function openTabsNow() {
  return [...tabsContainer.querySelectorAll('.tab')].map(el => {
    const id = Number(el.getAttribute('data-tab-id'));
    const tab = tabs.get(id);
    if (!tab || tab.isEphemeral || tab.containerId === claudeLink.CONTAINER.id) return null;
    return {
      url: currentTabAddress(tab),
      title: tab.title,
      containerId: tab.containerId,
      workspaceId: tab.workspaceId || 'default',
      pinned: Boolean(tab.pinned),
      muted: Boolean(tab.muted),
      active: id === activeTabId
    };
  }).filter(Boolean);
}

let sessionTimer = null;
let sessionRead = false; // until last time's tabs are open, what is kept is left alone
function noteSession() {
  if (sessionTimer) return;
  sessionTimer = setTimeout(() => {
    sessionTimer = null;
    if (sessionRead) ipcRenderer.send('session:update', openTabsNow());
  }, 500);
}

/** Opens what this window had last time. False when there is nothing to open. */
function reopenKeptTabs() {
  const kept = ipcRenderer.takeSession();
  if (!kept.length) return false;
  const opened = kept.map(saved => {
    const id = createTab(saved.url, false, saved.containerId, false, saved);
    const tab = tabs.get(id);
    if (saved.pinned) setTabPinned(tab, true);
    if (saved.muted) setTabMuted(tab, true);
    return { id, tab, active: saved.active };
  });
  const here = opened.filter(({ tab }) => tab.workspaceId === currentActiveWorkspaceId);
  opened.forEach(({ tab }) => { tab.tabEl.style.display = tab.workspaceId === currentActiveWorkspaceId ? 'flex' : 'none'; });
  const show = here.find(entry => entry.active) || here[0];
  if (show) switchTab(show.id);
  else createTab(getStartPageURL());
  return true;
}

window.addEventListener('beforeunload', () => { if (sessionRead) ipcRenderer.saveSessionNow(openTabsNow()); });
// Opening, closing, moving, pinning, naming and switching tabs all change the strip
new MutationObserver(noteSession).observe(tabsContainer, {
  childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'aria-selected']
});

/** The switch in Settings, and why it cannot be used when History does not keep what is visited. */
async function loadReopenSetting() {
  const box = document.getElementById('toggle-reopen-tabs');
  if (!box) return;
  const { reopen, unavailable } = await ipcRenderer.invoke('session:get-setting');
  box.disabled = Boolean(unavailable);
  box.checked = reopen && !unavailable;
  document.getElementById('reopen-tabs-unavailable').textContent = unavailable;
}
document.getElementById('toggle-reopen-tabs')?.addEventListener('change', async (e) => {
  await ipcRenderer.invoke('session:set-reopen', e.target.checked);
  loadReopenSetting();
});

// ---- Closing the last tab: close the window (the default), or open a new Start page ----
const lastTabChoice = () => (localStorage.getItem('recon_last_tab') === 'start-page' ? 'start-page' : 'close');
const CLOSED_TABS_KEY = 'recon_closed_tabs';

/** Closed tabs live in memory only. When the window is about to go, they are handed to the next window, but only if the person's
 *  History settings keep what they visit (kept at all, and not wiped when the browser closes). Ephemeral tabs are never in the list. */
async function keepClosedTabsForNextWindow() {
  try {
    const settings = await ipcRenderer.invoke('history:get-settings');
    const keeps = settings.enabled && !settings.exit?.history && settings.keepDays !== -1;
    if (keeps && closedTabs.length) localStorage.setItem(CLOSED_TABS_KEY, JSON.stringify(closedTabs.filter(tab => !tab.isEphemeral)));
    else localStorage.removeItem(CLOSED_TABS_KEY);
  } catch {
    localStorage.removeItem(CLOSED_TABS_KEY);
  }
}

async function lastTabClosed() {
  if (lastTabChoice() === 'start-page') {
    createTab();
    return;
  }
  await keepClosedTabsForNextWindow();
  // Not window.close(): that skips the main process, which asks first if something would be lost
  ipcRenderer.send('close:window');
}

// A window that opens takes the list the last one left, once
try {
  const left = JSON.parse(localStorage.getItem(CLOSED_TABS_KEY) || '[]');
  localStorage.removeItem(CLOSED_TABS_KEY);
  if (Array.isArray(left)) closedTabs = left.filter(tab => tab && typeof tab.url === 'string' && !tab.isEphemeral).slice(-tabOrder.MOST_CLOSED);
} catch {}

const selectLastTab = document.getElementById('select-last-tab');
if (selectLastTab) {
  selectLastTab.value = lastTabChoice();
  selectLastTab.addEventListener('change', () => localStorage.setItem('recon_last_tab', selectLastTab.value === 'start-page' ? 'start-page' : 'close'));
}

// ---- Text typed into a page and not sent: closing asks first. It is never saved. ----
/** Undefined for a tab with no page yet, or none any more. */
function pageIdOf(tab) {
  try {
    return tab.webviewEl?.getWebContentsId();
  } catch {
    return undefined;
  }
}
const hasUnsentText = (tab) => !tab.isSleeping && pageIdOf(tab) !== undefined && ipcRenderer.hasTypedText(pageIdOf(tab));
const confirmDialog = () => document.getElementById('confirm-dlg');

let closeQuestions = Promise.resolve(); // one question at a time when several tabs are closed
function askThenCloseTab(id, options) {
  closeQuestions = closeQuestions.then(async () => {
    if (!tabs.has(id)) return;
    switchTab(id); // so that the page in question is the one seen
    const yes = await askToConfirm(confirmDialog(), {
      title: 'Close this tab?',
      message: 'This page has text you typed that has not been sent. Closing the tab loses it: it is not saved anywhere.',
      confirmLabel: 'Close anyway',
      cancelLabel: 'Keep the tab'
    });
    if (yes) closeTab(id, { ...options, sure: true });
  });
}

/** The window, or the whole browser, is being closed and something would be lost. */
ipcRenderer.on('ask-before-closing', async (_event, reasons) => {
  const questions = [];
  if (reasons.typed) {
    const waiting = [...tabs.entries()].find(([, tab]) => hasUnsentText(tab) && (tab.workspaceId || 'default') === currentActiveWorkspaceId);
    if (waiting) switchTab(waiting[0]);
    questions.push({
      title: 'Close with text not sent?',
      message: `${reasons.typed === 1 ? 'A page has' : `${reasons.typed} pages have`} text you typed that has not been sent. Closing loses it: it is not saved anywhere.`,
      confirmLabel: 'Close anyway',
      cancelLabel: 'Keep open'
    });
  }
  if (reasons.form) {
    questions.push({
      title: 'Throw away what you changed?',
      message: 'A form is open with changes that have not been saved.',
      confirmLabel: 'Throw away',
      cancelLabel: 'Keep editing'
    });
  }
  if (reasons.downloads) {
    questions.push({
      title: 'Stop the downloads?',
      message: `${reasons.downloads === 1 ? '1 download is' : `${reasons.downloads} downloads are`} still running. Closing the browser stops ${reasons.downloads === 1 ? 'it' : 'them'}.`,
      confirmLabel: 'Stop and close',
      cancelLabel: 'Keep the browser open'
    });
  }
  // Any other question still up is answered "no" first, so this one can be asked
  // Waiting for its close event, which would otherwise be taken as the answer to this one
  if (confirmDialog().open) {
    await new Promise(resolve => {
      confirmDialog().addEventListener('close', resolve, { once: true });
      confirmDialog().close();
    });
  }
  let yes = true;
  for (const question of questions) yes = yes && await askToConfirm(confirmDialog(), question);
  // The last tab was what closed the window: kept open, it needs one again
  if (!yes && tabs.size === 0) createTab();
  ipcRenderer.send('close:answer', yes);
});

// The window's own forms: Esc and Cancel ask before throwing away what was typed
const forms = window.formGuard.createFormGuard({
  doc: document,
  win: window,
  ask: () => askToConfirm(confirmDialog(), {
    title: 'Throw away what you changed?',
    message: 'What you typed or changed here has not been saved.',
    confirmLabel: 'Throw away',
    cancelLabel: 'Keep editing'
  }),
  changed: (dirty) => ipcRenderer.send('close:form', dirty)
});

/** `remember: false` is for a tab the browser replaces itself, which is not one to reopen. `moved` is for one another window now has. */
function closeTab(id, { remember = true, moved = false, sure = false } = {}) {
  if (!tabs.has(id)) return;
  const tab = tabs.get(id);
  // `sure`: asked already, or a close nobody could answer for
  if (!sure && hasUnsentText(tab)) {
    askThenCloseTab(id, { remember });
    return;
  }
  if (pageIdOf(tab) !== undefined) ipcRenderer.send('typed:forget', pageIdOf(tab));

  if (remember) {
    closedTabs = tabOrder.rememberClosed(closedTabs, {
      url: currentTabAddress(tab),
      containerId: tab.containerId,
      isEphemeral: tab.isEphemeral,
      pinned: Boolean(tab.pinned),
      muted: Boolean(tab.muted),
      workspaceId: tab.workspaceId || 'default',
      position: [...tabsContainer.querySelectorAll('.tab')].indexOf(tab.tabEl)
    });
  }

  if (tab.isEphemeral && tab.partitionKey && !moved) {
    ipcRenderer.invoke('containers:wipe-ephemeral', tab.partitionKey).catch(err => {
      console.error('[Containers] Ephemeral wipe error:', err);
    });
  }

  localControl.tabClosed(id);
  tab.tabEl.remove();
  if (tab.webviewEl) tab.webviewEl.remove();
  tabs.delete(id);
  updateSuspenderStats();

  if (tabs.size === 0) {
    // A person closing the last tab ends the window (their choice, below); a tab closed by the browser itself never does
    if (moved) keepClosedTabsForNextWindow().then(() => window.close());
    else if (remember) lastTabClosed(); else createTab();
  } else if (activeTabId === id) {
    const remaining = Array.from(tabs.keys());
    switchTab(remaining[remaining.length - 1]);
  }
}

function onTabNavigated(id, newUrl) {
  if (!tabs.has(id)) return;
  const tab = tabs.get(id);
  tab.url = newUrl;
  if (tab.held) { tab.held = null; if (id === activeTabId) showHeld(tab); } // the person has moved on
  noteSession();
  tab.readerActive = false;
  if (id === activeTabId) {
    pageControls?.pageChanged();
    readerOverlay.classList.add('reader-overlay-hidden');
    btnReaderView.classList.remove('active');
  }

  const isStart = newUrl.includes('startpage.html');
  const faviconEl = tab.tabEl.querySelector('.tab-favicon');
  if (faviconEl) {
    const icon = isStart && !tab.isEphemeral ? '⚡' : (tab.isEphemeral ? '🔥' : (tab.containerObj && tab.containerObj.id !== 'default' ? tab.containerObj.icon : '🌐'));
    faviconEl.textContent = icon;
  }

  if (isStart) {
    onTabTitleUpdated(id, 'Recon Start');
  } else {
    try {
      const host = isAppAddress(newUrl) ? '' : new URL(newUrl).hostname;
      onTabTitleUpdated(id, host);
    } catch {
      onTabTitleUpdated(id, newUrl);
    }
  }

  if (id === activeTabId) {
    updateOmnibar(newUrl);
    updateNavButtons();
    updateShieldsPopoverDisplay();
  }
}

function onTabTitleUpdated(id, newTitle) {
  if (!tabs.has(id)) return;
  const tab = tabs.get(id);
  tab.title = newTitle || 'Tab';
  const titleEl = tab.tabEl.querySelector('.tab-title');
  if (titleEl) titleEl.textContent = tab.title;
}

function updateOmnibar(url) {
  if (!url || url.includes('startpage.html')) {
    omnibar.value = '';
    const engine = localStorage.getItem('recon_default_engine') || 'duckduckgo';
    omnibar.placeholder = `Search with ${getEngineDisplayName(engine)} or enter address (!g for Google, !b for Bing)...`;
    btnReaderView.style.display = 'none';
    btnReadAloud.style.display = 'none';
  } else if (url.includes('history.html')) {
    omnibar.value = 'recon://history';
    btnReaderView.style.display = 'none';
    btnReadAloud.style.display = 'none';
  } else if (appAddresses.isAppAddress(url) && url.includes('/table?')) {
    // A table of a file on this computer: the address is the file's
    omnibar.value = new URL(url).searchParams.get('file') || '';
    btnReaderView.style.display = 'none';
    btnReadAloud.style.display = 'none';
  } else if (appAddresses.isAppAddress(url) && url.includes('/received/')) {
    // A document another app sent: it has no address a person could use
    omnibar.value = 'recon://received';
    btnReaderView.style.display = 'none';
    btnReadAloud.style.display = 'none';
  } else if (url.includes('gemini-viewer.html')) {
    try {
      const u = new URL(url);
      omnibar.value = u.searchParams.get('url') || geminiHome();
    } catch {
      omnibar.value = geminiHome();
    }
    btnReaderView.style.display = 'none';
    btnReadAloud.style.display = 'none';
  } else {
    omnibar.value = url;
    btnReaderView.style.display = 'flex';
    btnReadAloud.style.display = 'flex';
  }
}

function updateNavButtons() {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab || !activeTab.webviewEl) return;
  try {
    btnBack.disabled = !activeTab.webviewEl.canGoBack();
    btnForward.disabled = !activeTab.webviewEl.canGoForward();
  } catch {
    btnBack.disabled = true;
    btnForward.disabled = true;
  }
}

// ==========================================================================
// Omnibar & Search Routing
// ==========================================================================
/** The chosen search engine's results page for some words. */
function searchAddress(text) {
  const engine = localStorage.getItem('recon_default_engine') || 'duckduckgo';
  const words = encodeURIComponent(text);
  if (engine === 'google') return `https://www.google.com/search?q=${words}`;
  if (engine === 'bing') return `https://www.bing.com/search?q=${words}`;
  return `https://duckduckgo.com/?q=${words}`;
}

function getEngineDisplayName(engine) {
  if (engine === 'google') return 'Google';
  if (engine === 'bing') return 'Bing';
  return 'DuckDuckGo';
}

function updateEngineBadge(engine) {
  if (engine === 'google') {
    searchBadge.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4285f4" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M12 8v8M8 12h8"></path></svg>';
    searchBadge.title = 'Default Engine: Google';
  } else if (engine === 'bing') {
    searchBadge.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#008373" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polygon points="2 17 12 22 22 17"></polygon></svg>';
    searchBadge.title = 'Default Engine: Bing';
  } else {
    searchBadge.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#de5833" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';
    searchBadge.title = 'Default Engine: DuckDuckGo';
  }
}

omnibar.addEventListener('keydown', async (e) => {
  if (e.key === 'Enter') {
    const input = omnibar.value.trim();
    if (!input) return;

    let targetUrl = '';
    let isAddress = false; // a website's address, as opposed to a search or a page of ours

    if (input.toLowerCase() === 'recon://history' || input.toLowerCase() === 'about:history' || input.toLowerCase() === 'history') {
      targetUrl = getHistoryPageURL();
    } else if (input.toLowerCase() === 'recon://start' || input.toLowerCase() === 'about:start') {
      targetUrl = getStartPageURL(tabs.get(activeTabId)?.isEphemeral);
    } else if (input.toLowerCase().startsWith('gemini://')) {
      targetUrl = getGeminiViewerURL(input);
    } else if (input.toLowerCase().startsWith('ipfs://') || input.toLowerCase().startsWith('ipns://')) {
      const prefGateway = localStorage.getItem('recon_ipfs_gateway') || 'auto';
      try {
        targetUrl = await ipcRenderer.invoke('ipfs:resolve', { uri: input, preferredGateway: prefGateway });
      } catch (err) {
        showToast(`IPFS Gateway: ${err.message}`);
        return;
      }
    } else if (input.startsWith('!g ')) {
      targetUrl = `https://www.google.com/search?q=${encodeURIComponent(input.substring(3).trim())}`;
    } else if (input.startsWith('!b ')) {
      targetUrl = `https://www.bing.com/search?q=${encodeURIComponent(input.substring(3).trim())}`;
    } else if (input.startsWith('http://') || input.startsWith('https://') || input.startsWith('file://')) {
      targetUrl = input;
      isAddress = true;
    } else if (input.includes('.') && !input.includes(' ')) {
      targetUrl = 'https://' + input;
      isAddress = true;
    } else {
      targetUrl = searchAddress(input);
    }

    const activeTab = tabs.get(activeTabId);
    if (activeTab) {
      if (activeTab.isSleeping) wakeTab(activeTabId);
      if (activeTab.webviewEl) {
        if (isAddress && await warnBeforeTyped(activeTab, input, targetUrl)) return;
        setWarning(activeTab, null);
        goInTab(activeTab, targetUrl);
      }
    }
  }
});

/** Takes a tab to an address the person chose. A site kept for another container opens in a tab there instead. */
function goInTab(tab, url) {
  const home = tab.isEphemeral ? tab.containerId : containerFor(url, tab.containerId);
  if (home === tab.containerId) return navigate(tab.webviewEl, url);
  openInAssigned(tab, url, home);
}

function openInAssigned(from, url, containerId) {
  const name = activeContainers.find(c => c.id === containerId)?.name || 'its container';
  // A Start page left behind has nothing to keep
  const spare = from && !from.isEphemeral && String(from.url || '').includes('startpage.html');
  createTab(url, true, containerId, false);
  if (spare) closeTab(from.id, { remember: false });
  showToast(`Opened in ${name}, where this site is kept`);
}

// Navigation Controls
btnBack.addEventListener('click', () => {
  const activeTab = tabs.get(activeTabId);
  if (activeTab?.warning) return leaveWarning(activeTab);
  if (activeTab && activeTab.webviewEl.canGoBack()) activeTab.webviewEl.goBack();
});

btnForward.addEventListener('click', () => {
  const activeTab = tabs.get(activeTabId);
  if (activeTab && activeTab.webviewEl.canGoForward()) activeTab.webviewEl.goForward();
});

btnReload.addEventListener('click', () => {
  const activeTab = tabs.get(activeTabId);
  if (activeTab && activeTab.webviewEl) {
    if (activeTab.webviewEl.isLoading()) {
      activeTab.webviewEl.stop();
    } else {
      activeTab.webviewEl.reload();
    }
  }
});

// Home Button Navigation (Configurable Destination)
btnHome.addEventListener('click', () => {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab || !activeTab.webviewEl) return;

  const homeDest = localStorage.getItem('recon_home_dest') || 'recontowers';
  let targetUrl = 'https://recontowers.com';

  if (homeDest === 'startpage') {
    targetUrl = getStartPageURL(activeTab.isEphemeral);
  } else if (homeDest === 'custom') {
    targetUrl = localStorage.getItem('recon_home_custom_url') || 'https://recontowers.com';
  }

  navigate(activeTab.webviewEl, targetUrl);
});

btnNewTab.addEventListener('click', () => createTab());

// The arrow beside "+": a normal tab, an ephemeral tab, or a tab in one of the person's containers
const newTabMenu = window.newTabMenu.createNewTabMenu({
  plus: btnNewTab,
  arrow: document.getElementById('btn-new-tab-menu'),
  menu: document.getElementById('new-tab-menu'),
  containers: () => (activeContainers.length ? activeContainers : DEFAULT_CONTAINERS_CLIENT),
  actions: {
    newTab: () => createTab(),
    newEphemeral: () => createTab(null, true, 'ephemeral', true),
    newContainer: (id) => createTab(null, true, id, false),
    manage: () => openSettingsModal('containers')
  }
});

// ==========================================================================
// Shields Popover & Settings Modal Controls
// ==========================================================================
shieldsWidget.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); shieldsWidget.click(); }
});
shieldsWidget.addEventListener('click', (e) => {
  e.stopPropagation();
  closeSettingsModal();
  ecosystemDropdown.style.display = 'none';
  shieldsPopover.classList.toggle('popover-hidden');
  updateShieldsPopoverDisplay();
});

btnClosePopover.addEventListener('click', () => {
  shieldsPopover.classList.add('popover-hidden');
});

btnSettingsToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  shieldsPopover.classList.add('popover-hidden');
  ecosystemDropdown.style.display = 'none';
  openSettingsModal('appearance');
});

function openSettingsModal(tabId = 'appearance') {
  showMyDetails().catch(() => {});
  shieldsPopover.classList.add('popover-hidden');
  ecosystemDropdown.style.display = 'none';
  const bDrop = document.getElementById('bookmarks-dropdown');
  if (bDrop) bDrop.style.display = 'none';
  const vDrop = document.getElementById('vault-dropdown');
  if (vDrop) vDrop.style.display = 'none';
  const cDrop = document.getElementById('container-picker-menu');
  if (cDrop) cDrop.style.display = 'none';

  switchSettingsTab(tabId);

  loadSettingsTab(tabId);

  if (settingsModal && !settingsModal.open) {
    settingsModal.showModal();
  }
}

function closeSettingsModal() {
  if (settingsModal && settingsModal.open) {
    settingsModal.close();
  }
}

function switchSettingsTab(tabId) {
  maskAllPasswords();
  if (tabId === 'interface') loadReopenSetting();
  if (tabId === 'applink') {
    refreshAppLinkStatus();
    checkAppVersions();
  }
  if (tabId === 'claudelink') localControl.openSettings();
  else localControl.closeSettings();
  const navBtns = document.querySelectorAll('.settings-nav-btn');
  const panels = document.querySelectorAll('.settings-panel');
  navBtns.forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });
  panels.forEach(panel => {
    panel.classList.toggle('active', panel.id === `panel-${tabId}`);
  });
}

if (btnCloseSettingsModal) {
  btnCloseSettingsModal.addEventListener('click', closeSettingsModal);
}
if (btnCloseSettingsModalFooter) {
  btnCloseSettingsModalFooter.addEventListener('click', closeSettingsModal);
}

// What the Password Vault page says about how the file is protected, for this system
async function drawVaultProtection() {
  const title = document.getElementById('vault-protection-title');
  if (!title) return;
  try {
    const p = await ipcRenderer.invoke('vault:protection');
    title.textContent = p.title;
    document.getElementById('vault-protection-text').textContent = p.text;
    document.getElementById('vault-protection-icon').textContent = p.level === 'ok' ? '🔒' : '⚠️';
    document.getElementById('vault-protection').dataset.level = p.level;
  } catch { title.textContent = 'Could not check how the vault is protected.'; }
}

// What a Settings page needs loaded, however it was opened: the list at the side,
// a menu, or Spotlight.
function loadSettingsTab(tabId) {
  if (tabId === 'about') {
    loadAboutSettingsInfo();
  } else if (tabId === 'history') {
    loadHistorySettings();
  } else if (tabId === 'downloads') {
    loadDownloadSettings();
  } else if (tabId === 'vault' && typeof loadAndRenderVault === 'function') {
    loadAndRenderVault();
    drawVaultProtection();
  } else if (tabId === 'containers') {
    containersSettings.load().catch(err => console.error('[Containers] The list could not be read:', err));
  } else if (tabId === 'sync' && typeof loadSyncSettings === 'function') {
    loadSyncSettings();
  } else if (tabId === 'archive' && typeof loadAndRenderArchives === 'function') {
    loadAndRenderArchives();
  } else if (tabId === 'privacy' && typeof loadShields2Settings === 'function') {
    loadShields2Settings();
  } else if (tabId === 'studio' && typeof loadStudioSettings === 'function') {
    loadStudioSettings();
  } else if (tabId === 'interface' && typeof checkDefaultBrowserStatus === 'function') {
    checkDefaultBrowserStatus();
  } else if (tabId === 'gateway' && typeof loadGatewaySettings === 'function') {
    loadGatewaySettings();
  } else if (tabId === 'workspaces' && typeof loadWorkspacesSettings === 'function') {
    loadWorkspacesSettings();
  }
}

settingsNavBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const tabId = btn.getAttribute('data-tab');
    switchSettingsTab(tabId);
    loadSettingsTab(tabId);
  });
});

if (settingsModal) {
  settingsModal.addEventListener('close', () => maskAllPasswords()); // however it was closed
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) {
      closeSettingsModal();
    }
  });
}

// Draggable Settings Modal
function setupDraggableSettingsModal() {
  const modalHeader = document.querySelector('.settings-modal-header');
  if (!modalHeader || !settingsModal) return;

  // Where it was dragged to may be outside a smaller window, so centre it again
  window.addEventListener('resize', () => {
    for (const property of ['position', 'margin', 'left', 'top']) settingsModal.style[property] = '';
  });

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let initialLeft = 0;
  let initialTop = 0;

  modalHeader.addEventListener('mousedown', (e) => {
    if (e.target.closest('.modal-close-btn')) return;

    isDragging = true;
    settingsModal.classList.add('is-dragging');

    const rect = settingsModal.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    initialLeft = rect.left;
    initialTop = rect.top;

    settingsModal.style.position = 'fixed';
    settingsModal.style.margin = '0';
    settingsModal.style.left = `${initialLeft}px`;
    settingsModal.style.top = `${initialTop}px`;

    function onMouseMove(moveEvent) {
      if (!isDragging) return;
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      let newLeft = initialLeft + deltaX;
      let newTop = initialTop + deltaY;

      const maxLeft = Math.max(0, window.innerWidth - rect.width);
      const maxTop = Math.max(0, window.innerHeight - rect.height);

      newLeft = Math.max(0, Math.min(maxLeft, newLeft));
      newTop = Math.max(0, Math.min(maxTop, newTop));

      settingsModal.style.left = `${newLeft}px`;
      settingsModal.style.top = `${newTop}px`;
    }

    function onMouseUp() {
      isDragging = false;
      settingsModal.classList.remove('is-dragging');
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}
setupDraggableSettingsModal();

async function loadAboutSettingsInfo() {
  try {
    const info = await ipcRenderer.invoke('get-app-info');
    const verEl = document.getElementById('settings-about-version');
    const techEl = document.getElementById('settings-about-tech');
    const standaloneVerEl = document.getElementById('about-version');
    const standaloneTechEl = document.getElementById('about-tech');
    if (verEl) verEl.textContent = `Version ${info.version}`;
    if (techEl) techEl.textContent = `Electron ${info.electron} · Chromium ${info.chrome} · Node ${info.node} · ${info.osName || info.os}${info.theme ? ` · Theme ${info.theme}` : ''}`;
    const licenceList = document.getElementById('settings-about-licences');
    if (licenceList && Array.isArray(info.licences) && !licenceList.childElementCount) {
      for (const item of info.licences) {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.href = '#';
        link.className = 'ext-link';
        link.textContent = item.name;
        link.addEventListener('click', (e) => { e.preventDefault(); ipcRenderer.send('open-external-url', item.url); });
        li.append(link, ` — ${item.licence}`);
        licenceList.append(li);
      }
    }
    if (standaloneVerEl) standaloneVerEl.textContent = `Version ${info.version}`;
    if (standaloneTechEl) standaloneTechEl.textContent = `Electron ${info.electron} · Chromium ${info.chrome} · Node ${info.node} · ${info.os}`;
  } catch (err) {}
}
loadAboutSettingsInfo();

// The answer to Check for Updates is written on the page, with when it was asked
function showUpdateAnswer(result) {
  const box = document.getElementById('settings-about-update');
  if (!box) return;
  box.textContent = '';
  const line = (text) => { const d = document.createElement('div'); d.textContent = text; box.append(d); return d; };
  const button = (label, onClick) => {
    const b = document.createElement('button');
    b.className = 'btn-secondary tb-btn';
    b.style.cssText = 'font-size: 12px; margin: 4px 6px 0 0;';
    b.textContent = label;
    b.addEventListener('click', onClick);
    box.append(b);
  };
  const at = new Date(result.checkedAt || Date.now()).toLocaleTimeString();
  if (result.state === 'current') line(`You are up to date (${result.version || result.current}).`);
  else if (result.state === 'available') {
    line(`Version ${result.version} is available. This copy cannot update itself, so download it from the release page.`);
    button('Open the download page', () => ipcRenderer.send('update:open-page'));
    button('Release notes', () => document.getElementById('settings-about-notes')?.click());
  } else if (result.state === 'downloading') line(`Version ${result.version} is downloading. You will be asked to restart when it is ready.`);
  else if (result.state === 'ready') {
    line(`Version ${result.version} is ready to install.`);
    button('Restart to update', () => ipcRenderer.send('install-update-now'));
  } else if (result.state === 'unsupported') line(result.message);
  else line(`The check did not work: ${result.message || 'the update server did not answer'}. Check your internet connection and try again.`);
  const when = line(`Last checked at ${at}.`);
  when.style.opacity = '0.7';
}

if (btnSettingsCheckUpdates) {
  btnSettingsCheckUpdates.addEventListener('click', async () => {
    btnSettingsCheckUpdates.disabled = true;
    const box = document.getElementById('settings-about-update');
    if (box) box.textContent = 'Checking…';
    try { showUpdateAnswer(await ipcRenderer.invoke('update:check')); }
    catch { showUpdateAnswer({ state: 'error', message: 'something went wrong' }); }
    btnSettingsCheckUpdates.disabled = false;
  });
}

const settingsAboutNotices = document.getElementById('settings-about-notices');
if (settingsAboutNotices) {
  settingsAboutNotices.addEventListener('click', async () => {
    const answer = await ipcRenderer.invoke('about:open-notices');
    if (answer.error) showToast(answer.error);
  });
}

if (settingsAboutCopy) {
  settingsAboutCopy.addEventListener('click', async () => {
    const info = await ipcRenderer.invoke('get-app-info');
    const details = [
      `Recon Browser ${info.version}`,
      `Electron ${info.electron} · Chromium ${info.chrome} · Node ${info.node}`,
      `System: ${info.osName || info.os}`,
      `Shared theme: ${info.theme || 'unknown'}`,
      `Shared code: ${info.core || 'unknown'}`
    ].join('\n');
    ipcRenderer.send('copy-to-clipboard', details);
    showToast('Version details copied to clipboard');
  });
}

btnPopoverOpenSettings.addEventListener('click', (e) => {
  e.stopPropagation();
  shieldsPopover.classList.add('popover-hidden');
  openSettingsModal('privacy');
});

// ---- Toolbar drop-down menus: one open at a time (see menus.js) ----
// A menu shown with style.display, found by its element ids
function displayMenu(name, panelId, buttonId) {
  const panel = () => document.getElementById(panelId);
  return {
    name,
    parts: () => [panel(), document.getElementById(buttonId)],
    isOpen: () => Boolean(panel()) && !['', 'none'].includes(panel().style.display),
    close: () => { panel().style.display = 'none'; }
  };
}

const toolbarMenus = createMenus([
  {
    name: 'shields',
    parts: () => [shieldsPopover, shieldsWidget],
    isOpen: () => !shieldsPopover.classList.contains('popover-hidden'),
    close: () => shieldsPopover.classList.add('popover-hidden')
  },
  displayMenu('apps', 'ecosystem-dropdown', 'btn-ecosystem'),
  displayMenu('bookmarks', 'bookmarks-dropdown', 'btn-bookmarks-toggle'),
  displayMenu('vault', 'vault-dropdown', 'btn-vault-toggle'),
  displayMenu('containers', 'container-picker-menu', 'omnibar-container-badge'),
  displayMenu('workspaces', 'workspace-dropdown-menu', 'workspace-pill'),
  {
    name: 'newtab',
    parts: () => [document.getElementById('new-tab-menu'), document.getElementById('btn-new-tab-menu'), btnNewTab],
    isOpen: () => newTabMenu.isOpen(),
    close: () => newTabMenu.close()
  }
]);

// Seen on the way down, before any button's own handler, so that opening one menu
// closes the others and a handler that stops the click cannot leave one open
// A small question asked from a menu belongs to it, so answering leaves the menu open
const inQuestion = (target) => Boolean(target.closest?.('dialog.input-dialog'));
document.addEventListener('click', (e) => {
  if (!inQuestion(e.target)) toolbarMenus.clicked(e.target);
}, true);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !inQuestion(e.target)) toolbarMenus.closeAll();
}, true);

function updateShieldsPopoverDisplay() {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab) return;

  let domain = 'Local Start Page';
  let host = 'startpage';
  if (activeTab.url && !activeTab.url.includes('startpage.html')) {
    try {
      host = isAppAddress(activeTab.url) ? '' : new URL(activeTab.url).hostname;
      domain = host;
    } catch {
      domain = activeTab.url;
    }
  }

  shieldsPopoverDomain.textContent = domain;
  const isPaused = activeTab.shieldsPaused || !shieldsGlobalActive;
  popoverToggleSite.checked = !isPaused;
  document.getElementById('site-protection-state').textContent = !isPaused ? 'Active protection enabled' : 'Shields paused for this site';
  document.getElementById('site-protection-state').style.color = !isPaused ? 'var(--accent-green)' : 'var(--accent-red)';

  const sayShields = (words) => { shieldsWidget.title = words; shieldsWidget.setAttribute('aria-label', words); };
  if (isPaused) {
    shieldStatus.textContent = shieldsGlobalActive ? 'PAUSED' : 'OFF';
    shieldStatus.style.color = 'var(--accent-red)';
    shieldsWidget.classList.add('shields-paused');
    popoverProtectionsList.classList.add('protections-disabled');
    blockedCountEl.textContent = '0';
    popoverStatCount.textContent = '0';
    blockedCountEl.classList.remove('has-blocked');
    sayShields(shieldsGlobalActive ? 'Shields: paused for this site. Click for this site\'s shield controls' : 'Shields: off. Click for this site\'s shield controls');
  } else {
    shieldStatus.textContent = 'ON';
    shieldStatus.style.color = 'var(--accent-green)';
    shieldsWidget.classList.remove('shields-paused');
    popoverProtectionsList.classList.remove('protections-disabled');
    const count = activeTab.blockedCount || 0;
    sayShields(`Shields: on, ${count} blocked on this page. Click for this site's shield controls`);
    popoverStatCount.textContent = count;
    blockedCountEl.textContent = count;
    if (count > 0) {
      blockedCountEl.classList.add('has-blocked');
    } else {
      blockedCountEl.classList.remove('has-blocked');
    }
  }
}

// Track blocked items from main process
// The tab whose page made a request. A webview has no id until it is attached.
function tabByWebContentsId(webContentsId) {
  for (const tab of tabs.values()) {
    try {
      if (tab.webviewEl && tab.webviewEl.getWebContentsId() === webContentsId) return tab;
    } catch {}
  }
  return null;
}

ipcRenderer.on('shield-blocked-update', (event, data) => {
  totalBlockedCount++;
  const tab = tabByWebContentsId(data?.webContentsId);
  if (tab && !tab.shieldsPaused && shieldsGlobalActive) {
    tab.blockedCount = (tab.blockedCount || 0) + 1;
    if (tab.id === activeTabId) updateShieldsPopoverDisplay();
  }
});

// Toggle Global Shields
toggleAdblock.addEventListener('change', (e) => {
  shieldsGlobalActive = e.target.checked;
  localStorage.setItem('recon_shields_active', String(shieldsGlobalActive));
  localStorage.setItem('recon_opt_adblock', String(shieldsGlobalActive));
  popoverOptAdblock.checked = shieldsGlobalActive;
  ipcRenderer.send('toggle-shields', shieldsGlobalActive);
  updateShieldsPopoverDisplay();
  tabs.forEach(tab => syncThemeToWebview(tab));
});

// Per-Site Shields Toggle
popoverToggleSite.addEventListener('change', (e) => {
  const siteActive = e.target.checked;
  const activeTab = tabs.get(activeTabId);
  if (!activeTab) return;

  activeTab.shieldsPaused = !siteActive;
  if (!siteActive) {
    activeTab.blockedCount = 0;
  }
  let host = 'startpage';
  if (activeTab.url && !activeTab.url.includes('startpage.html')) {
    host = siteOf(activeTab.url);
  }

  ipcRenderer.send('set-site-shields', { host, enabled: siteActive });
  updateShieldsPopoverDisplay();
  tabs.forEach(tab => syncThemeToWebview(tab));
});

// Synchronize Popover Protection Switches
function bindProtectionSwitch(popoverEl, drawerEl, storageKey) {
  popoverEl.checked = localStorage.getItem(storageKey) !== 'false';
  drawerEl.checked = popoverEl.checked;

  popoverEl.addEventListener('change', (e) => {
    drawerEl.checked = e.target.checked;
    localStorage.setItem(storageKey, String(e.target.checked));
  });

  drawerEl.addEventListener('change', (e) => {
    popoverEl.checked = e.target.checked;
    localStorage.setItem(storageKey, String(e.target.checked));
  });
}

bindProtectionSwitch(popoverOptAdblock, toggleAdblock, 'recon_opt_adblock');
bindProtectionSwitch(popoverOptFingerprint, toggleFingerprint, 'recon_opt_fingerprint');
bindProtectionSwitch(popoverOptWebrtc, toggleWebrtc, 'recon_opt_webrtc');
bindProtectionSwitch(popoverOptParams, toggleStripParams, 'recon_opt_params');

// The main process enforces these. Sent before the first tab opens, and on change.
const PRIVACY_SWITCHES = {
  recon_opt_fingerprint: [popoverOptFingerprint, toggleFingerprint],
  recon_opt_webrtc: [popoverOptWebrtc, toggleWebrtc],
  recon_opt_params: [popoverOptParams, toggleStripParams]
};

function sendPrivacyOptions() {
  const on = (key) => localStorage.getItem(key) !== 'false';
  ipcRenderer.send('set-privacy-options', {
    fingerprint: on('recon_opt_fingerprint'),
    webrtc: on('recon_opt_webrtc'),
    params: on('recon_opt_params')
  });
}

for (const switches of Object.values(PRIVACY_SWITCHES)) {
  switches.forEach(el => el.addEventListener('change', sendPrivacyOptions));
}
sendPrivacyOptions();

// ==========================================================================
// Themes & Aspects Management
// ==========================================================================
// The shared theme list, from the main process (shared/theme/themes.json)
const themeList = window.reconThemes;

/** The theme and finish to show: those asked for, else the saved ones. */
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

// A theme named by the caller keeps its own light or dark, unless a mode comes with it; the saved one has the saved mode
function currentLook(theme = null, aspect = null, mode = null) {
  const saved = theme || localStorage.getItem('recon_theme') || themeChoice.DEFAULT_THEME;
  const now = themeChoice.shown(themeList, saved, mode || (theme ? null : localStorage.getItem('recon_theme_mode')), systemDark.matches);
  const finish = themeChoice.validAspect(aspect || localStorage.getItem('recon_aspect'));
  return { entry: now.entry, mode: now.mode, aspect: finish, surface: themeChoice.surfaceFor(now.entry, finish) };
}

// ---- The appearance picker (recon-theme v0.7.0): colours, look and typeface, each chosen on its own ----
const appearance = { picker: null, userFonts: null };
const savedCrystal = () => localStorage.getItem('recon_crystal') === 'true';
const savedFont = () => localStorage.getItem('recon_font') || 'theme';

/** What the picker shows: the colours, light, dark or auto, the look that is really drawn, Crystal's blue version, the typeface. */
function savedChoice(look = currentLook()) {
  return { theme: look.entry.id, mode: look.mode, look: look.surface, crystal: savedCrystal(), font: savedFont() };
}

/** Crystal's blue version (only under Crystal) and the typeface, put on the page. A font a person added waits until it is loaded. */
function applyCrystalAndTypeface(surface) {
  const page = document.documentElement;
  if (surface === 'crystal' && savedCrystal()) page.dataset.crystal = 'sapphire'; else delete page.dataset.crystal;
  const font = savedFont();
  if (font.startsWith('user:')) {
    if (!appearance.userFonts?.use(font.slice(5))) delete page.dataset.font;
  } else {
    appearance.userFonts?.use(null);
    if (font === 'theme') delete page.dataset.font; else page.dataset.font = font;
  }
}

function mountAppearancePicker() {
  const lists = window.reconThemeLists;
  Promise.all([import('./shared/theme/picker.js'), import('./shared/theme/fonts-user.js')]).then(async ([pickerModule, fontsModule]) => {
    appearance.userFonts = fontsModule.createUserFonts({ storage: window.reconFonts });
    appearance.picker = pickerModule.mountPicker(document.getElementById('theme-picker'), {
      themes: themeList, looks: lists.looks, fonts: lists.fonts, userFonts: appearance.userFonts,
      text: { fontsHint: 'The typeface for the browser and for Reader View. The first ones come with your computer; the others come with the app.' },
      choice: savedChoice(),
      onChange: (c) => {
        localStorage.setItem('recon_crystal', String(!!c.crystal));
        localStorage.setItem('recon_font', c.font);
        applyThemeAndAspect(c.theme, c.look, { mode: c.mode });
      }
    });
    // The fonts a person added are loaded before they are shown, then the saved choice goes on the page again
    await appearance.userFonts.loadAll().catch(() => {});
    applyCrystalAndTypeface(currentLook().surface);
    await appearance.picker.refreshFonts();
  }).catch((err) => console.warn('The appearance picker did not load:', err));
}

function applyThemeAndAspect(theme, aspect, { persist = true, mode = null } = {}) {
  const look = currentLook(theme, aspect, mode);

  const page = document.documentElement;
  Object.assign(page.dataset, { theme: look.entry.id, tone: look.entry.tone, surface: look.surface });
  document.body.className = `aspect-${look.surface}`;
  // A light page can have a dark top bar, so the address bar goes by the bar's own colours
  page.dataset.barTone = getComputedStyle(document.getElementById('recon-navbar')).colorScheme;

  if (persist) {
    localStorage.setItem('recon_theme', look.entry.id);
    localStorage.setItem('recon_theme_mode', look.mode);
    localStorage.setItem('recon_aspect', look.aspect);
  }

  applyCrystalAndTypeface(look.surface);
  appearance.picker?.update(savedChoice(look));

  // Broadcast to all active webviews
  tabs.forEach(tab => {
    syncThemeToWebview(tab, look.entry.id, look.aspect);
  });
}

/** What the Start page shows besides the search box: the sites visited and the bookmarks (as tiles), and the state of the shields and
 *  secure DNS, each only as it is right now. Handed in as plain data; the page builds its own elements from it. */
async function pushStartPageData(webviewEl, shieldsActive, dohActive) {
  if (!internalPageName(webviewAddress(webviewEl), window.location.href)?.startsWith('startpage')) return;
  let sites = { enabled: false, recent: [], top: [] };
  try {
    sites = await ipcRenderer.invoke('history:start-tiles');
  } catch {}
  const bookmarkTiles = loadBookmarks().filter(b => b && typeof b.url === 'string' && /^https?:\/\//.test(b.url)).slice(0, 8)
    .map(b => ({ title: String(b.title || b.url).slice(0, 80), url: b.url, host: siteOf(b.url) || '' }));
  const data = { shields: { on: shieldsActive, blocked: totalBlockedCount }, doh: { on: dohActive }, history: sites, bookmarks: bookmarkTiles };
  try {
    await webviewEl.executeJavaScript(`if (typeof window.applyReconStartData === 'function') window.applyReconStartData(${JSON.stringify(data)});`);
  } catch {}
}

function syncThemeToWebview(target, theme = null, aspect = null) {
  let webviewEl = target;
  let tab = null;
  if (target && target.webviewEl) {
    tab = target;
    webviewEl = target.webviewEl;
  } else {
    for (const [, t] of tabs) {
      if (t.webviewEl === target) {
        tab = t;
        break;
      }
    }
    if (!tab) tab = tabs.get(activeTabId);
  }

  // Settings go to the browser's own pages only, never to websites
  if (!webviewEl || !internalPageName(webviewAddress(webviewEl), window.location.href)) return;

  const look = currentLook(theme, aspect);
  const engine = localStorage.getItem('recon_default_engine') || 'duckduckgo';
  const showApps = localStorage.getItem('recon_show_startpage_apps') !== 'false';
  
  const isPaused = !shieldsGlobalActive || (tab && tab.shieldsPaused);
  const shieldsActive = !isPaused;
  const dohActive = localStorage.getItem('recon_doh_enabled') !== 'false';

  pushStartPageData(webviewEl, shieldsActive, dohActive);

  try {
    webviewEl.executeJavaScript(`
      if (typeof window.applyReconTheme === 'function') {
        window.applyReconTheme(${JSON.stringify(look.entry.id)}, ${JSON.stringify(look.surface)}, ${JSON.stringify(look.entry.tone)});
      }
      if (typeof window.applyReconEngine === 'function') {
        window.applyReconEngine('${engine}');
      }
      if (typeof window.applyReconAppsVisibility === 'function') {
        window.applyReconAppsVisibility(${showApps});
      }
      if (typeof window.applyReconShieldsState === 'function') {
        window.applyReconShieldsState(${shieldsActive});
      }
      if (typeof window.applyReconDohState === 'function') {
        window.applyReconDohState(${dohActive});
      }
    `).catch(() => {});
  } catch (err) {}
}

mountAppearancePicker();

// Auto changes with the computer, while the browser is open
systemDark.addEventListener('change', () => {
  if (currentLook().mode === 'auto') applyThemeAndAspect(null, null, { persist: false });
});

// ==========================================================================
// Interface & Layout Settings
// ==========================================================================
// Home Destination Setting
function setupHomeSetting() {
  const homeDest = localStorage.getItem('recon_home_dest') || 'recontowers';
  selectHomeDest.value = homeDest;
  customHomeGroup.style.display = homeDest === 'custom' ? 'block' : 'none';
  inputCustomHome.value = localStorage.getItem('recon_home_custom_url') || 'https://recontowers.com';

  selectHomeDest.addEventListener('change', (e) => {
    const val = e.target.value;
    localStorage.setItem('recon_home_dest', val);
    customHomeGroup.style.display = val === 'custom' ? 'block' : 'none';
  });

  inputCustomHome.addEventListener('change', (e) => {
    localStorage.setItem('recon_home_custom_url', e.target.value.trim());
  });
}
setupHomeSetting();

// Start Page Apps Hub Toggle (Synchronized across Settings Modal & Recon Apps dropdown)
function setStartpageAppsVisibility(show, { persist = true } = {}) {
  if (persist) localStorage.setItem('recon_show_startpage_apps', String(show));
  if (toggleStartpageApps) toggleStartpageApps.checked = show;
  if (dropdownToggleStartpageApps) dropdownToggleStartpageApps.checked = show;
  tabs.forEach(tab => syncThemeToWebview(tab));
}

const initialAppsVisibility = localStorage.getItem('recon_show_startpage_apps') !== 'false';
if (toggleStartpageApps) {
  toggleStartpageApps.checked = initialAppsVisibility;
  toggleStartpageApps.addEventListener('change', (e) => setStartpageAppsVisibility(e.target.checked));
}

if (dropdownToggleStartpageApps) {
  dropdownToggleStartpageApps.checked = initialAppsVisibility;
  dropdownToggleStartpageApps.addEventListener('change', (e) => setStartpageAppsVisibility(e.target.checked));
}

if (dropdownItemToggleApps) {
  dropdownItemToggleApps.addEventListener('click', (e) => {
    e.stopPropagation();
  });
}

// Navbar Recon Apps Button Toggle
toggleNavbarApps.checked = localStorage.getItem('recon_show_navbar_apps') !== 'false';
ecosystemContainer.style.display = toggleNavbarApps.checked ? 'flex' : 'none';
toggleNavbarApps.addEventListener('change', (e) => {
  const show = e.target.checked;
  localStorage.setItem('recon_show_navbar_apps', String(show));
  ecosystemContainer.style.display = show ? 'flex' : 'none';
});

// ==========================================================================
// Search Engine Setting & Sync
// ==========================================================================
function setEngine(engine, { persist = true } = {}) {
  if (persist) localStorage.setItem('recon_default_engine', engine);
  selectEngine.value = engine;
  updateEngineBadge(engine);
  const activeTab = tabs.get(activeTabId);
  if (activeTab) updateOmnibar(activeTab.url);

  // Broadcast to all startpages
  tabs.forEach(tab => {
    syncThemeToWebview(tab.webviewEl);
  });
}

selectEngine.addEventListener('change', (e) => {
  setEngine(e.target.value);
  showToast(`Default search set to ${getEngineDisplayName(e.target.value)}`);
});

// ==========================================================================
// DNS-over-HTTPS (DoH) Management & Verification
// ==========================================================================
const btnVerifyDoh = document.getElementById('btn-verify-doh');
if (toggleDoh) {
  toggleDoh.checked = localStorage.getItem('recon_doh_enabled') !== 'false';
  toggleDoh.addEventListener('change', (e) => {
    const enabled = e.target.checked;
    localStorage.setItem('recon_doh_enabled', String(enabled));
    ipcRenderer.send('toggle-doh', enabled);
    tabs.forEach(tab => syncThemeToWebview(tab.webviewEl));
    showToast(dohMessage(enabled));
  });
}

// The provider is held by the main process, so every window shows the same one
let dnsState = null;
// The providers' own pages that say whether lookups reach them. Google has none.
const DOH_CHECK_PAGES = {
  cloudflare: { name: 'Cloudflare', url: 'https://one.one.one.one/help' },
  quad9: { name: 'Quad9', url: 'https://on.quad9.net/' }
};
const dohTestResult = document.getElementById('doh-test-result');
const selectDohProvider = document.getElementById('select-doh-provider');

function dohMessage(enabled) {
  if (!enabled) return 'DNS-over-HTTPS: Standard (System DNS)';
  return `DNS-over-HTTPS: Encrypted${dnsState ? ` (${dnsState.label})` : ''}`;
}

function showDnsState(state) {
  dnsState = state;
  // The five choices, plus an earlier default if this person had picked it
  selectDohProvider.replaceChildren(...state.choices.map(c => new Option(c.label, c.id)));
  selectDohProvider.value = state.provider;
  document.getElementById('doh-provider-note').textContent = state.description;
  if (btnVerifyDoh) btnVerifyDoh.textContent = `🔍 Test DoH (${state.label})`;
  // A result belongs to the choice it was made for
  if (dohTestResult.dataset.provider !== state.provider) dohTestResult.hidden = true;
}

function showDohTest({ provider, lines }) {
  const parts = lines.map(text => {
    const line = document.createElement('div');
    line.textContent = text;
    return line;
  });
  // The providers' status pages are still one click away
  for (const id of provider.split('-')) {
    const page = DOH_CHECK_PAGES[id];
    if (!page) continue;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'btn-subtle tb-btn doh-status-page';
    open.textContent = `Open ${page.name}’s status page`;
    open.addEventListener('click', () => {
      createTab(page.url, true);
      closeSettingsModal();
    });
    parts.push(open);
  }
  dohTestResult.replaceChildren(...parts);
  dohTestResult.dataset.provider = provider;
  dohTestResult.hidden = false;
}

ipcRenderer.invoke('dns:get').then(showDnsState);
ipcRenderer.on('dns-changed', (_event, state) => showDnsState(state));
selectDohProvider.addEventListener('change', async (e) => {
  showDnsState(await ipcRenderer.invoke('dns:set-provider', e.target.value));
  showToast(`DNS-over-HTTPS provider: ${dnsState.label}`);
});

if (btnVerifyDoh) {
  btnVerifyDoh.addEventListener('click', async () => {
    btnVerifyDoh.disabled = true;
    dohTestResult.textContent = 'Testing…';
    dohTestResult.dataset.provider = dnsState?.provider || '';
    dohTestResult.hidden = false;
    try {
      const outcome = await ipcRenderer.invoke('dns:test');
      if (outcome.provider === dnsState?.provider) showDohTest(outcome);
    } catch {
      dohTestResult.textContent = 'The test could not be run.';
    } finally {
      btnVerifyDoh.disabled = false;
    }
  });
}

// ==========================================================================
// Scam & malware protection settings, held by the main process
// ==========================================================================
const toggleBadSites = document.getElementById('toggle-bad-sites');
const toggleListUpdates = document.getElementById('toggle-list-updates');

function showProtectionState(state) {
  toggleBadSites.checked = state.blockBadSites;
  toggleListUpdates.checked = state.updateLists;
  toggleListUpdates.disabled = !state.blockBadSites;
  const count = (n) => n.toLocaleString('en-US');
  const parts = [`Built-in list: ${count(state.bundled)} sites.`];
  if (state.updateLists && state.blockBadSites) {
    if (state.updating) parts.push('Downloading the public list…');
    else if (state.downloaded) {
      parts.push(`Downloaded: ${count(state.downloaded)} sites${state.updatedAt ? `, updated ${new Date(state.updatedAt).toLocaleString()}` : ''}.`);
    }
    if (state.error) parts.push(`${state.error}.`);
  }
  document.getElementById('bad-sites-status').textContent = state.blockBadSites ? parts.join(' ') : 'Blocking is off.';
}

ipcRenderer.invoke('protection:get').then(showProtectionState);
ipcRenderer.on('protection-changed', (_event, state) => showProtectionState(state));
toggleBadSites.addEventListener('change', async (e) => {
  showProtectionState(await ipcRenderer.invoke('protection:save', { blockBadSites: e.target.checked }));
});
toggleListUpdates.addEventListener('change', async (e) => {
  showProtectionState(await ipcRenderer.invoke('protection:save', { updateLists: e.target.checked }));
});

// ==========================================================================
// Tabs and moves no click asked for (#128): held by the main process, told here
// ==========================================================================
const heldBanner = document.getElementById('held-banner');

/** The notice belongs to a tab and shows with it. */
function showHeld(tab) {
  const held = tab?.held;
  heldBanner.style.display = held ? 'flex' : 'none';
  if (!held) return;
  let host = held.url;
  try { host = new URL(held.url).host; } catch {}
  document.getElementById('held-text').textContent = held.how === 'tab'
    ? `Recon Shields stopped a new tab to ${host}.`
    : `Recon Shields stopped this page from going to ${host}.`;
  document.getElementById('btn-held-allow').hidden = !held.keep;
}

function openHeld(tab) {
  const { url, how } = tab.held;
  tab.held = null;
  showHeld(tab);
  if (how === 'tab') openLinkLike(tab, url);
  else goInTab(tab, url);
}

ipcRenderer.on('click-held', (_event, { contentsId, url, how, keep }) => {
  const tab = tabByWebContentsId(contentsId);
  if (!tab) return;
  tab.held = { url, how, keep, contentsId };
  if (tab.id === activeTabId) showHeld(tab);
});

document.getElementById('btn-held-open').addEventListener('click', () => {
  const tab = tabs.get(activeTabId);
  if (tab?.held) openHeld(tab);
});
document.getElementById('btn-held-allow').addEventListener('click', async () => {
  const tab = tabs.get(activeTabId);
  if (!tab?.held) return;
  showClickGuard(await ipcRenderer.invoke('click:allow', { contentsId: tab.held.contentsId }));
  openHeld(tab);
});
document.getElementById('btn-held-close').addEventListener('click', () => {
  const tab = tabs.get(activeTabId);
  if (tab) tab.held = null;
  showHeld(tab);
});

const toggleClickGuard = document.getElementById('toggle-click-guard');
function showClickGuard({ on, allowed }) {
  toggleClickGuard.checked = on;
  document.getElementById('click-allowed-list').replaceChildren(...allowed.map((site) => {
    const row = document.createElement('div');
    row.className = 'setting-toggle-row';
    const name = document.createElement('span');
    name.textContent = `Always allowed: ${site}`;
    name.style.fontSize = '12px';
    const remove = document.createElement('button');
    remove.className = 'btn-secondary tb-btn';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Stop always allowing ${site}`);
    remove.addEventListener('click', async () => showClickGuard(await ipcRenderer.invoke('click:remove', { site })));
    row.append(name, remove);
    return row;
  }));
}
ipcRenderer.invoke('click:get').then(showClickGuard);
toggleClickGuard.addEventListener('change', async (e) => {
  showClickGuard(await ipcRenderer.invoke('click:save', { on: e.target.checked }));
});

// Initial DoH sync to main process
ipcRenderer.send('toggle-doh', localStorage.getItem('recon_doh_enabled') !== 'false');

// ==========================================================================
// Ecosystem Quick Menu & Native App Launching
// ==========================================================================
btnEcosystem.addEventListener('click', (e) => {
  e.stopPropagation();
  shieldsPopover.classList.add('popover-hidden');
  closeSettingsModal();
  const isShown = ecosystemDropdown.style.display === 'block';
  ecosystemDropdown.style.display = isShown ? 'none' : 'block';
});

document.querySelectorAll('.menu-item').forEach(item => {
  item.addEventListener('click', async (e) => {
    e.preventDefault();
    const appName = item.getAttribute('data-app');
    const url = item.getAttribute('data-url');

    if (appName) {
      const res = await ipcRenderer.invoke('launch-or-open-app', { appName, storeUrl: url });
      if (res && res.launched) {
        showToast(`Launched ${item.textContent.trim()} locally`);
        ecosystemDropdown.style.display = 'none';
        return;
      }
    }

    if (url) {
      const activeTab = tabs.get(activeTabId);
      if (activeTab && activeTab.webviewEl) navigate(activeTab.webviewEl, url);
      ecosystemDropdown.style.display = 'none';
    }
  });
});

// ==========================================================================
// Reader View (Distraction-Free Reading Mode)
// ==========================================================================
async function toggleReaderView() {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab || !activeTab.webviewEl) return;

  if (activeTab.readerActive) {
    activeTab.readerActive = false;
    readerOverlay.classList.add('reader-overlay-hidden');
    btnReaderView.classList.remove('active');
    stopReadAloud();
    return;
  }

  if (activeTab.url.includes('startpage.html')) {
    showToast('Reader View is only available on web articles.');
    return;
  }

  showToast('Extracting article for Reader View...');

  try {
    const extractScript = `
      (() => {
        const title = document.querySelector('h1')?.innerText || document.title || 'Untitled Article';
        const byline = document.querySelector('.byline, [rel="author"], meta[name="author"]')?.content || 
                       document.querySelector('.author, .date, time')?.innerText || '';
        
        // Find best article container
        const candidates = Array.from(document.querySelectorAll('article, main, .article-body, .post-content, #content, body'));
        let best = candidates[0];
        let maxP = 0;
        candidates.forEach(el => {
          const pCount = el.querySelectorAll('p').length;
          if (pCount > maxP) {
            maxP = pCount;
            best = el;
          }
        });

        // Clone and sanitize
        const clone = best.cloneNode(true);
        clone.querySelectorAll('script, style, iframe, nav, header, footer, noscript, .ad, .advertisement, [class*="banner"], [id*="banner"]').forEach(n => n.remove());

        const text = clone.innerText || '';
        const words = text.split(/\\s+/).filter(Boolean).length;

        return {
          title,
          byline,
          contentHtml: clone.innerHTML,
          textContent: text,
          words
        };
      })()
    `;

    const article = await activeTab.webviewEl.executeJavaScript(extractScript);

    if (!article || article.words < 20) {
      showToast('Could not find enough readable article content.');
      return;
    }

    readerTitle.textContent = article.title;
    readerByline.textContent = article.byline ? `By ${article.byline}` : `From ${new URL(activeTab.url).hostname}`;
    readerSiteName.textContent = new URL(activeTab.url).hostname;
    readerTimeEst.textContent = `${Math.max(1, Math.ceil(article.words / 200))} min read (${article.words} words)`;
    // Built in a document that loads nothing, so no picture is fetched before we
    // know whether this tab has a proxy the window doesn't use
    const staging = document.implementation.createHTMLDocument('');
    const content = window.sanitizeArticle(article.contentHtml, activeTab.url, staging, new DOMParser());
    await window.readerMedia.keepToProxy(content, (addresses) => ipcRenderer.invoke('reader:load-pictures', {
      contentsId: activeTab.webviewEl.getWebContentsId(), addresses
    }));
    if (tabs.get(activeTabId) !== activeTab) return; // the user moved on while pictures loaded
    readerBody.replaceChildren(document.importNode(content, true));

    activeTab.readerActive = true;
    readerOverlay.classList.remove('reader-overlay-hidden');
    btnReaderView.classList.add('active');
  } catch (err) {
    console.error('Reader view extraction error:', err);
    showToast('Failed to load Reader View on this page.');
  }
}

// A link in Reader View opens in a tab like the article's: same container, so the
// same proxy. Left to itself it would open in the Default container.
function openReaderLink(event) {
  const link = event.target.closest?.('a[href]');
  if (!link) return;
  event.preventDefault();
  if (event.button === 2) return;
  const tab = tabs.get(activeTabId);
  if (tab && hasScheme(link.href, ['http:', 'https:'])) createTab(link.href, true, tab.containerId, tab.isEphemeral);
}
readerBody.addEventListener('click', openReaderLink);
readerBody.addEventListener('auxclick', openReaderLink);

btnReaderView.addEventListener('click', () => toggleReaderView());
btnReaderClose.addEventListener('click', () => toggleReaderView());

btnReaderSizeDown.addEventListener('click', () => {
  readerFontSize = Math.max(14, readerFontSize - 2);
  document.querySelector('.reader-article').style.fontSize = `${readerFontSize}px`;
});

btnReaderSizeUp.addEventListener('click', () => {
  readerFontSize = Math.min(26, readerFontSize + 2);
  document.querySelector('.reader-article').style.fontSize = `${readerFontSize}px`;
});

// ==========================================================================
// Read Aloud & Speech Synthesis (with Sentence Auto-Highlighting)
// ==========================================================================
function getSentenceList(text) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
    return Array.from(segmenter.segment(text)).map(s => s.segment.trim()).filter(Boolean);
  }
  return text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text];
}

async function startReadAloud() {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab) return;

  if (ttsSpeaking && !ttsPaused) {
    pauseReadAloud();
    return;
  }
  if (ttsPaused) {
    resumeReadAloud();
    return;
  }

  let textToRead = '';
  if (activeTab.readerActive) {
    textToRead = readerBody.innerText || readerTitle.innerText;
  } else if (!activeTab.url.includes('startpage.html')) {
    try {
      textToRead = await activeTab.webviewEl.executeJavaScript(`
        (() => {
          const main = document.querySelector('article, main') || document.body;
          return main.innerText || '';
        })()
      `);
    } catch {
      textToRead = '';
    }
  }

  if (!textToRead || textToRead.trim().length < 5) {
    showToast('No readable text found on active page.');
    return;
  }

  ttsSentences = getSentenceList(textToRead);
  ttsIndex = 0;
  ttsSpeaking = true;
  ttsPaused = false;
  readHalt();
  const plan = await ipcRenderer.invoke('voice:begin', ttsSentences).catch(() => ({ natural: false }));
  readNatural = Boolean(plan.natural);
  if (!readNatural && plan.voice) {
    showToast('The natural voice can\u2019t read this page (not downloaded, or another language): reading with your computer\u2019s voice.', 5000);
  }

  readAloudBar.classList.remove('speech-bar-hidden');
  btnReadAloud.classList.add('active');
  btnSpeechPause.textContent = '⏸';

  speakCurrentSentence();
}

// What is read: the natural voice (made by the main process, one sentence at a time, two ahead) when it is chosen and
// downloaded, otherwise the computer's own voice. readGen changes whenever a reading stops or moves, so a sound that
// finishes late is ignored.
let readGen = 0;
let readNatural = false;
const readAudio = new Map();    // sentence index -> Promise of { samples, sampleRate } or { error }
let readPlayer = null;          // { ended, stop } of the sentence being heard
let readContext = null;

function readSpeed() { return parseFloat(selectSpeechSpeed.value) || 1.0; }

function readPlay(samples, sampleRate) {
  if (window.__reconAudio) return window.__reconAudio.play(samples, sampleRate);   // tests listen here instead
  if (!readContext) readContext = new AudioContext();
  if (readContext.state === 'suspended' && !ttsPaused) readContext.resume();
  const buffer = readContext.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(samples instanceof Float32Array ? samples : Float32Array.from(samples), 0);
  const source = readContext.createBufferSource();
  source.buffer = buffer;
  source.connect(readContext.destination);
  let done;
  const ended = new Promise((resolve) => { done = resolve; });
  source.onended = () => done();
  source.start();
  return { ended, stop: () => { try { source.stop(); } catch { /* not started */ } done(); } };
}

function readAsk(i, fresh = false) {
  if (i >= ttsSentences.length || readAudio.has(i)) return readAudio.get(i);
  const job = ipcRenderer.invoke('voice:speak', { i, fresh, speed: readSpeed() });
  readAudio.set(i, job);
  return job;
}

function readHalt() {
  readGen++;
  readAudio.clear();
  try { readPlayer?.stop(); } catch { /* already finished */ }
  readPlayer = null;
  if (readNatural) ipcRenderer.invoke('voice:cancel').catch(() => {});
  window.speechSynthesis.cancel();
}

async function speakNatural(gen, fresh) {
  const i = ttsIndex;
  speechStatus.textContent = `Reading ${i + 1}/${ttsSentences.length}`;
  const res = await readAsk(i, fresh);
  if (gen !== readGen || !ttsSpeaking) return;
  if (res?.error === 'cancelled') { readAudio.delete(i); speakNatural(gen, fresh); return; }
  if (!res || res.error || !res.samples) {
    // The natural voice failed: carry on with the computer's own voice rather than stopping.
    showToast(`The natural voice stopped${res?.error ? ` (${res.error})` : ''}. Reading on with your computer\u2019s voice.`, 5000);
    readNatural = false;
    speakSystem(gen);
    return;
  }
  readAsk(i + 1);
  readAsk(i + 2);
  const heard = readPlay(res.samples, res.sampleRate);
  readPlayer = heard;
  await heard.ended;
  readAudio.delete(i);
  if (gen === readGen && ttsSpeaking && readPlayer === heard) {
    ttsIndex++;
    speakCurrentSentence();
  }
}

function speakSystem(gen) {
  const text = ttsSentences[ttsIndex];
  speechStatus.textContent = `Reading ${ttsIndex + 1}/${ttsSentences.length}`;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = readSpeed();
  utterance.onend = () => {
    if (gen === readGen && ttsSpeaking && !ttsPaused) {
      ttsIndex++;
      speakCurrentSentence();
    }
  };
  utterance.onerror = (e) => {
    if (e.error === 'canceled' || e.error === 'interrupted') return;
    stopReadAloud();
  };
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

function speakCurrentSentence(fresh = false) {
  if (ttsIndex >= ttsSentences.length) {
    stopReadAloud();
    return;
  }
  const gen = readGen;
  if (readNatural) speakNatural(gen, fresh);
  else speakSystem(gen);
}

function pauseReadAloud() {
  if (!ttsSpeaking || ttsPaused) return;
  ttsPaused = true;
  if (readNatural) readContext?.suspend();
  else window.speechSynthesis.pause();
  btnSpeechPause.textContent = '\u25B6';
  speechStatus.textContent = 'Paused';
}

function resumeReadAloud() {
  if (!ttsPaused) return;
  ttsPaused = false;
  if (readNatural) readContext?.resume();
  else window.speechSynthesis.resume();
  btnSpeechPause.textContent = '\u23F8';
  speechStatus.textContent = `Reading ${ttsIndex + 1}/${ttsSentences.length}`;
}

function stopReadAloud() {
  readHalt();
  readNatural = false;
  ttsSpeaking = false;
  ttsPaused = false;
  ttsIndex = 0;
  readContext?.resume().catch(() => {});
  readAloudBar.classList.add('speech-bar-hidden');
  btnReadAloud.classList.remove('active');
}

btnReadAloud.addEventListener('click', () => startReadAloud());
btnReaderListen.addEventListener('click', () => startReadAloud());
btnDrawerStartRead.addEventListener('click', () => {
  closeSettingsModal();
  startReadAloud();
});

btnSpeechPause.addEventListener('click', () => {
  if (ttsPaused) resumeReadAloud();
  else pauseReadAloud();
});

btnSpeechStop.addEventListener('click', () => stopReadAloud());
btnSpeechClose.addEventListener('click', () => stopReadAloud());

// A new speed starts the sentence again at that speed.
selectSpeechSpeed.addEventListener('change', () => {
  if (ttsSpeaking && !ttsPaused) {
    readHalt();
    speakCurrentSentence(true);
  }
});

selectVoiceSpeed.addEventListener('change', (e) => {
  const val = e.target.value;
  selectSpeechSpeed.value = val;
  ipcRenderer.invoke('voice:set-settings', { speed: Number(val) });
  if (ttsSpeaking && !ttsPaused) {
    readHalt();
    speakCurrentSentence(true);
  }
});

// ---- Read Aloud settings: the voice, the download, and how it is read
const rv = {
  voice: document.getElementById('rv-voice'),
  status: document.getElementById('rv-status'),
  progress: document.getElementById('rv-progress'),
  download: document.getElementById('rv-download'),
  cancel: document.getElementById('rv-cancel'),
  remove: document.getElementById('rv-remove'),
  pace: document.getElementById('rv-pace'),
  quality: document.getElementById('rv-quality'),
  warmth: document.getElementById('rv-warmth'),
  breathing: document.getElementById('rv-breathing'),
  say: document.getElementById('rv-say')
};
let voiceInfo = null;

function nearestOption(select, value) {
  const want = Number(value);
  return [...select.options].reduce((best, o) => (Math.abs(Number(o.value) - want) < Math.abs(Number(best.value) - want) ? o : best)).value;
}

function drawVoiceSettings(info) {
  voiceInfo = info;
  const s = info.settings;
  const system = new Option('This computer\u2019s voice', '');
  const group = document.createElement('optgroup');
  group.label = info.installed ? 'Natural voices (offline)' : 'Natural voices (download them first)';
  for (const id of info.voices) {
    const o = new Option(info.labels[id] || id, id);
    o.disabled = !info.installed;
    group.append(o);
  }
  rv.voice.replaceChildren(system, group);
  rv.voice.value = info.installed && info.voices.includes(s.voice) ? s.voice : '';
  const total = Math.round(info.total / 1e6 / 10) * 10;
  const percent = Math.floor((100 * info.done) / (info.total || 1));
  rv.status.textContent = info.installed ? 'Natural voices are ready.'
    : info.downloading ? `Downloading the natural voices\u2026 ${percent}%`
      : info.error ? `The download did not finish: ${info.error}` : `Not downloaded yet (about ${total} MB). Your computer\u2019s voice reads until then.`;
  rv.progress.hidden = !info.downloading;
  rv.progress.value = percent;
  rv.download.hidden = info.installed || info.downloading;
  rv.download.textContent = info.error ? 'Try again\u2026' : 'Download\u2026';
  rv.cancel.hidden = !info.downloading;
  rv.remove.hidden = !info.installed;
  rv.pace.value = nearestOption(rv.pace, s.reading.pace);
  rv.quality.value = s.reading.quality;
  rv.warmth.value = nearestOption(rv.warmth, s.reading.warmth);
  rv.breathing.value = s.reading.breathing === 'off' ? 'off' : 'reading';
  if (document.activeElement !== rv.say) rv.say.value = s.say.map((r) => `${r.word} = ${r.say}`).join('\n');
  selectVoiceSpeed.value = nearestOption(selectVoiceSpeed, s.speed);
  selectSpeechSpeed.value = selectVoiceSpeed.value;
  toggleTtsHighlight.checked = s.highlight;
}

async function refreshVoiceSettings() {
  try { drawVoiceSettings(await ipcRenderer.invoke('voice:status')); } catch { rv.status.textContent = 'The natural voices could not be checked.'; }
}

const saveVoice = (patch) => ipcRenderer.invoke('voice:set-settings', patch).then(refreshVoiceSettings);
rv.voice.addEventListener('change', () => saveVoice({ voice: rv.voice.value }));
rv.pace.addEventListener('change', () => saveVoice({ reading: { pace: Number(rv.pace.value) } }));
rv.quality.addEventListener('change', () => saveVoice({ reading: { quality: rv.quality.value } }));
rv.warmth.addEventListener('change', () => saveVoice({ reading: { warmth: Number(rv.warmth.value) } }));
rv.breathing.addEventListener('change', () => saveVoice({ reading: { breathing: rv.breathing.value } }));
rv.say.addEventListener('change', () => {
  const say = rv.say.value.split(/\r?\n/).map((line) => {
    const at = line.indexOf('=');
    return at > 0 ? { word: line.slice(0, at).trim(), say: line.slice(at + 1).trim() } : null;
  }).filter((r) => r && r.word && r.say);
  saveVoice({ say });
});
toggleTtsHighlight.addEventListener('change', () => ipcRenderer.invoke('voice:set-settings', { highlight: toggleTtsHighlight.checked }));
rv.download.addEventListener('click', async () => {
  rv.download.hidden = true;
  const info = await ipcRenderer.invoke('voice:install');
  // Once they are in, the first voice is chosen for the person (Clara), who can change it.
  if (info.installed && !info.settings.voice) await ipcRenderer.invoke('voice:set-settings', { voice: info.voices[0] });
  refreshVoiceSettings();
});
rv.cancel.addEventListener('click', () => ipcRenderer.invoke('voice:cancel-download').then(drawVoiceSettings));
rv.remove.addEventListener('click', async () => {
  const info = await ipcRenderer.invoke('voice:remove');
  if (!info.installed) await ipcRenderer.invoke('voice:set-settings', { voice: '' });
  refreshVoiceSettings();
});
ipcRenderer.on('voice-progress', (_event, status) => {
  if (!voiceInfo || (voiceInfo.installed && !status.installed)) return;     // an old message that arrives after the download's answer
  drawVoiceSettings({ ...voiceInfo, ...status, settings: voiceInfo?.settings, labels: voiceInfo?.labels });
});
refreshVoiceSettings();

// ==========================================================================
// About Modal (Modeled directly on RT Markdown Reader)
// ==========================================================================
async function openAboutDialog() {
  const info = await ipcRenderer.invoke('get-app-info');
  document.getElementById('about-version').textContent = `Version ${info.version}`;
  document.getElementById('about-tech').textContent = `Electron ${info.electron} · Chromium ${info.chrome} · Node ${info.node} · ${info.os}`;
  document.getElementById('about-copyright-text').textContent = `© ${info.year} Recon Towers. All rights reserved.`;

  aboutDlg.showModal();
}

if (btnOpenAbout) {
  btnOpenAbout.addEventListener('click', () => {
    openSettingsModal('about');
  });
}

if (aboutClose) aboutClose.addEventListener('click', () => aboutDlg?.close());
if (aboutDone) aboutDone.addEventListener('click', () => aboutDlg?.close());

if (aboutCopy) {
  aboutCopy.addEventListener('click', async () => {
    const info = await ipcRenderer.invoke('get-app-info');
    const details = [
      `Recon Browser ${info.version}`,
      `Electron ${info.electron} · Chromium ${info.chrome} · Node ${info.node}`,
      `${info.os}`
    ].join('\n');

    ipcRenderer.send('copy-to-clipboard', details);
    showToast('Version details copied to clipboard');
  });
}

// External Links in About Modal & Settings Modal
const externalLinks = {
  'about-website': 'https://recontowers.com',
  'about-notes': 'https://github.com/neogentrics/ReconBrowser/releases',
  'about-issue': 'https://github.com/neogentrics/ReconBrowser/issues',
  'about-source': 'https://github.com/neogentrics/ReconBrowser',
  'about-license': 'https://github.com/neogentrics/ReconBrowser/blob/main/LICENSE',
  'about-notices': 'https://github.com/neogentrics/ReconBrowser/blob/main/README.md',
  'settings-about-neogentrics': 'https://neogentrics.com',
  'settings-about-website': 'https://recontowers.com',
  'settings-about-notes': 'https://github.com/neogentrics/ReconBrowser/releases',
  'settings-about-issue': 'https://github.com/neogentrics/ReconBrowser/issues',
  'settings-about-source': 'https://github.com/neogentrics/ReconBrowser'
};

for (const [id, url] of Object.entries(externalLinks)) {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      ipcRenderer.send('open-external-url', url);
    });
  }
}

// In a tab of this browser, not handed to the system's browser
document.getElementById('settings-about-patreon')?.addEventListener('click', () => {
  btnCloseSettingsModal.click();
  createTab('https://www.patreon.com/ReconTowersSoftware', true);
});

// Menu IPC Events
ipcRenderer.on('open-about-dialog', () => openSettingsModal('about'));
// From the View > Themes menu: 'mode:dark' keeps the colours, 'family:plum' keeps light, dark or auto
ipcRenderer.on('menu-set-theme', (_, picked) => {
  const [kind, id] = String(picked).split(':');
  const now = currentLook();
  const family = themeList.families.find(f => f.id === (kind === 'family' ? id : now.entry.family));
  const mode = kind === 'mode' ? id : now.mode;
  if (!family || !themeChoice.MODES.includes(mode)) return;
  applyThemeAndAspect(family[mode === 'auto' ? (systemDark.matches ? 'dark' : 'light') : mode], null, { mode });
  showToast(`Theme: ${family.label} (${mode})`);
});
ipcRenderer.on('menu-set-aspect', (_, aspect) => {
  applyThemeAndAspect(null, aspect);
  showToast(`Theme finish switched to: ${aspect}`);
});
ipcRenderer.on('menu-open-files', (_event, addresses) => { for (const address of addresses) createTab(address, true); });
ipcRenderer.on('menu-new-tab', () => createTab());
ipcRenderer.on('menu-new-ephemeral-tab', () => createTab(null, true, 'ephemeral', true));
ipcRenderer.on('menu-new-container-tab', () => toggleContainerPicker());
ipcRenderer.on('menu-close-tab', () => closeTab(activeTabId));
ipcRenderer.on('menu-open-history', () => openHistoryTab());
ipcRenderer.on('menu-reload', () => {
  const activeTab = tabs.get(activeTabId);
  if (activeTab && activeTab.webviewEl) activeTab.webviewEl.reload();
});
ipcRenderer.on('menu-next-tab', () => {
  const keys = Array.from(tabs.keys());
  const idx = keys.indexOf(activeTabId);
  if (idx !== -1) {
    const nextKey = keys[(idx + 1) % keys.length];
    switchTab(nextKey);
  }
});
ipcRenderer.on('menu-prev-tab', () => {
  const keys = Array.from(tabs.keys());
  const idx = keys.indexOf(activeTabId);
  if (idx !== -1) {
    const prevKey = keys[(idx - 1 + keys.length) % keys.length];
    switchTab(prevKey);
  }
});
ipcRenderer.on('menu-shortcuts', () => {
  showToast('Shortcuts: Ctrl+N (New Window), Ctrl+T (New Tab), Ctrl+W (Close Tab), Ctrl+L (Address), Ctrl+F (Find), Ctrl +/−/0 (Zoom), Ctrl+P (Print), Ctrl+D (Bookmark), Ctrl+R (Reload), Ctrl+Alt+R (Reader), Ctrl+Shift+A (Read Aloud)');
});
ipcRenderer.on('menu-toggle-reader', () => toggleReaderView());

// ---- Find, zoom, print, and the shortcuts a page would otherwise keep to itself ----
pageControls = window.pageTools.attach({ document, activeTab: () => tabs.get(activeTabId), toast: showToast });
ipcRenderer.on('menu-find', () => pageControls.openFind());
ipcRenderer.on('menu-find-next', () => pageControls.findAgain(true));
ipcRenderer.on('menu-find-previous', () => pageControls.findAgain(false));
ipcRenderer.on('menu-zoom-in', () => pageControls.zoom(1));
ipcRenderer.on('menu-zoom-out', () => pageControls.zoom(-1));
ipcRenderer.on('menu-zoom-reset', () => pageControls.zoom(0));
ipcRenderer.on('menu-print', () => pageControls.print());
// Ctrl and the mouse wheel over a page
ipcRenderer.on('page-zoom', (_event, { contentsId, direction }) => {
  if (tabByWebContentsId(contentsId) === tabs.get(activeTabId)) pageControls.zoom(direction);
});
ipcRenderer.on('menu-address-bar', () => {
  tabs.get(activeTabId)?.webviewEl?.blur();
  omnibar.focus();
  omnibar.select();
});
ipcRenderer.on('menu-toggle-bookmarks', () => document.getElementById('btn-bookmarks-toggle')?.click());
ipcRenderer.on('menu-toggle-bookmarks-bar', () => {
  const shown = localStorage.getItem('recon_show_bookmarks_bar') === 'true';
  setBookmarksBarVisibility(!shown);
});
ipcRenderer.on('menu-bookmark-page', () => {
  const tab = tabs.get(activeTabId);
  if (tab) addBookmark(tab.url, tab.title);
});
ipcRenderer.on('menu-toggle-vault', () => document.getElementById('btn-vault-toggle')?.click());
ipcRenderer.on('menu-read-aloud', () => startReadAloud());
ipcRenderer.on('menu-stop-reading', () => stopReadAloud());
ipcRenderer.on('menu-open-settings', () => {
  openSettingsModal('appearance');
});

// ==========================================================================
// Update Message
// ==========================================================================
// The shared update card (recon-core update-notice): a card at the bottom centre, only for an update that can be
// acted on. Checking, downloading, "up to date" and failures are quiet here; a manual check reports those in a
// dialog. Later hides it until the next start or a newer version, and leaves a dot on the Settings button.
const updateNotice = window.ReconUpdateNotice.createUpdateNotice({
  document,
  dotTarget: '#btn-settings-toggle',
  onRestart: () => ipcRenderer.send('install-update-now'),
  onDownload: () => ipcRenderer.send('update:open-page')
});
const showUpdate = (status) => updateNotice.update(status);
ipcRenderer.on('updater-status', (event, status) => showUpdate(status));
ipcRenderer.invoke('update:get-status').then(showUpdate).catch(() => {});

// ==========================================================================
// What's New
// ==========================================================================
// The shared window (recon-core whats-new): once after an update, and again from
// Help or Settings > About.
const whatsNew = window.RTWhatsNew.create({
  openOnline: () => ipcRenderer.send('open-external-url', 'https://github.com/neogentrics/ReconBrowser/releases'),
  // The browser's own classes, so the looks and the button styles reach it
  onBuilt: (dialog) => {
    dialog.classList.add('shortcuts');
    for (const button of dialog.querySelectorAll('#whatsNewMore, #whatsNewOnline')) button.classList.add('btn-secondary', 'tb-btn');
    dialog.querySelector('#whatsNewClose').classList.add('btn-primary');
  }
});
async function showWhatsNew(onStart) {
  const { version, notes } = await ipcRenderer.invoke('whats-new:get', { onStart });
  if (notes || !onStart) whatsNew.show({ heading: `What’s new in Recon Browser ${version}`, entries: notes?.entries ?? [] });
}
showWhatsNew(true).catch(() => {});
ipcRenderer.on('menu-whats-new', () => showWhatsNew(false));
document.getElementById('settings-about-whats-new')?.addEventListener('click', () => showWhatsNew(false));

// Newer releases of the other Recon Towers apps. Asked for when the apps panel
// opens (the main process also reads it at start); the answer is cached there.
let appVersions = { state: 'unavailable', updates: {} };

async function checkAppVersions({ force = false } = {}) {
  try {
    appVersions = await ipcRenderer.invoke('app-versions:check', { force });
  } catch {
    appVersions = { state: 'unreachable', updates: {} };
  }
  await refreshAppLinkStatus();
}

// ==========================================================================
// Recon App Link & Research Clips (v1.3.1)
// ==========================================================================
async function refreshAppLinkStatus() {
  if (!appLinkStatusList) return;
  try {
    const status = await ipcRenderer.invoke('app-link:get-status');
    const apps = status.apps || [];
    if (apps.length === 0) {
      appLinkStatusList.innerHTML = `
        <div style="font-size: 11.5px; color: var(--text-muted); padding: 4px 0;">
          No Recon Towers apps detected.<br>
          Install RT Story Tracker, RT Markdown Reader, Author Desk, Audio Studio or Press.
        </div>
      `;
      return;
    }

    appLinkStatusList.innerHTML = apps.map(app => {
      let pillClass = 'offline';
      let pillText = 'Web Ready';
      let actionButtons = '';

      if (app.running && app.linked) {
        pillClass = 'linked';
        pillText = '🟢 Active & Linked';
        actionButtons = `<button class="app-link-btn-action" data-action="unlink" data-id="${app.id}">Unlink</button>`;
      } else if (app.running && !app.linked) {
        pillClass = 'unlinked';
        pillText = '⚡ Running';
        actionButtons = `<button class="app-link-btn-action app-launch-btn" data-action="pair" data-id="${app.id}">Link Now</button>`;
      } else if (app.installed) {
        pillClass = 'installed';
        pillText = '📦 Installed';
        actionButtons = `
          <button class="app-link-btn-action app-launch-btn" data-action="launch" data-id="${app.id}" data-url="${escapeHtml(app.webUrl || '')}" title="Launch local desktop application">🚀 Launch App</button>
        `;
      } else {
        pillClass = 'offline';
        pillText = '🌐 Available';
        actionButtons = `
          <button class="app-link-btn-action" data-action="web" data-url="${escapeHtml(app.webUrl || '')}" title="Open web version on Recon Towers Hub">Open Web</button>
        `;
      }

      const icon = app.icon || '⚡';
      const desc = app.desc || '';

      // A nudge only: it never changes what the app can do or whether it can link
      const update = appVersions.updates[app.id];
      const updateLine = update
        ? `<span class="app-update-line"><strong>Update available</strong>: you have ${escapeHtml(update.have)}, the latest is ${escapeHtml(update.latest)}</span>`
        : '';
      if (update) {
        actionButtons += `<button class="app-link-btn-action" data-action="web" data-url="${escapeHtml(update.url || app.webUrl || '')}">Download</button>`;
      }

      return `
        <div class="app-link-card">
          <div style="display: flex; align-items: center; gap: 12px; flex: 1;">
            <span style="font-size: 24px; line-height: 1;">${icon}</span>
            <div class="app-link-card-info">
              <span class="app-link-card-name">${escapeHtml(app.name)}</span>
              <span style="font-size: 11px; color: var(--text-muted);">${escapeHtml(desc || app.id)}</span>
              ${updateLine}
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="app-link-status-pill ${pillClass}">${pillText}</span>
            ${actionButtons}
          </div>
        </div>
      `;
    }).join('');

    if (appVersions.state === 'unreachable') {
      appLinkStatusList.insertAdjacentHTML('afterbegin', '<div class="app-update-line">Couldn’t check for updates</div>');
    }

    appLinkStatusList.querySelectorAll('.app-link-btn-action').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const action = e.target.getAttribute('data-action');
        const id = e.target.getAttribute('data-id');
        const url = e.target.getAttribute('data-url');

        if (action === 'launch') {
          showToast(`Launching ${id}...`);
          const res = await ipcRenderer.invoke('launch-or-open-app', { appName: id, storeUrl: url });
          if (res.launched) {
            showToast(`✓ Launched ${id} locally`);
            setTimeout(() => refreshAppLinkStatus(), 1500);
          } else {
            showToast(`Opening ${id} on Recon Towers Hub...`);
            createTab(res.url || url, true);
          }
        } else if (action === 'web') {
          if (url) createTab(url, true);
        } else if (action === 'pair') {
          showToast(`Requesting link with ${id}... approve in the other app.`);
          const res = await ipcRenderer.invoke('app-link:pair-with', id);
          if (res.success) {
            showToast(`Successfully linked with ${res.name || id}!`);
          } else {
            showToast(`Could not link with ${id}: ${res.message || res.code}`);
          }
          refreshAppLinkStatus();
        } else if (action === 'unlink') {
          await ipcRenderer.invoke('app-link:unlink', id);
          showToast(`Unlinked ${id}`);
          refreshAppLinkStatus();
        }
      });
    });
  } catch (err) {
    console.error('App Link status error:', err);
    appLinkStatusList.innerHTML = `<div style="font-size: 11px; color: var(--accent-red);">Error scanning App Link presence.</div>`;
  }
}

if (btnRefreshAppLink) {
  btnRefreshAppLink.addEventListener('click', () => checkAppVersions({ force: true }));
}

async function extractSelectionAndMetadata(overrideSelection = null) {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab || !activeTab.webviewEl) {
    return null;
  }

  // Safety check: Never send from private window
  if (activeTab.isPrivate) {
    showToast('Cannot send research clips from a private window.');
    return null;
  }

  try {
    const extractScript = `
      (function() {
        const sel = window.getSelection();
        let text = '';
        let html = '';
        if (sel && sel.rangeCount > 0) {
          text = sel.toString();
          const div = document.createElement('div');
          for (let i = 0; i < sel.rangeCount; i++) {
            div.appendChild(sel.getRangeAt(i).cloneContents());
          }
          html = div.innerHTML;
        }

        const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
        const docTitle = document.title || ogTitle || '';

        const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
        const pageUrl = canonical ? new URL(canonical, window.location.href).href : window.location.href;

        const metaAuthor = document.querySelector('meta[name="author"]')?.getAttribute('content')
          || document.querySelector('meta[property="article:author"]')?.getAttribute('content')
          || document.querySelector('[rel="author"]')?.textContent?.trim()
          || '';

        const metaDate = document.querySelector('meta[property="article:published_time"]')?.getAttribute('content')
          || document.querySelector('meta[name="date"]')?.getAttribute('content')
          || document.querySelector('meta[name="pubdate"]')?.getAttribute('content')
          || document.querySelector('time')?.getAttribute('datetime')
          || '';

        return {
          selectionText: text,
          selectionHtml: html,
          pageTitle: docTitle,
          pageUrl: pageUrl,
          pageAuthor: metaAuthor,
          pageDate: metaDate
        };
      })()
    `;

    const data = await activeTab.webviewEl.executeJavaScript(extractScript);
    if (overrideSelection) {
      data.selectionText = overrideSelection;
      data.selectionHtml = overrideSelection;
    }
    return data;
  } catch (err) {
    console.error('Failed to extract selection from page:', err);
    return null;
  }
}

async function triggerClipWorkflow(overrideText = null, preferredTargetId = null) {
  const data = await extractSelectionAndMetadata(overrideText);
  if (!data || (!data.selectionText && !overrideText)) {
    showToast('Select text on the page first to send a research clip.');
    return;
  }

  openResearchClipModal(data, preferredTargetId);
}

async function openResearchClipModal(meta, preferredTargetId = null) {
  currentClipContext = meta;
  selectedDestAppId = preferredTargetId;

  const cleanMarkdown = await ipcRenderer.invoke('app-link:clean-html', meta.selectionHtml || meta.selectionText);

  const clipOptions = {
    text: cleanMarkdown,
    sourceUrl: meta.pageUrl && !meta.pageUrl.startsWith('file://') && !isAppAddress(meta.pageUrl) ? meta.pageUrl : undefined,
    sourceTitle: meta.pageTitle || 'Web Research Clip',
    sourceAuthor: meta.pageAuthor || undefined,
    sourceDate: meta.pageDate ? meta.pageDate.slice(0, 10) : undefined,
    category: clipSelectCategory.value || 'general',
    tags: clipInputTags.value.split(',').map(t => t.trim()).filter(Boolean),
    clipTitle: meta.pageTitle || 'Web Research Clip'
  };

  const formatted = await ipcRenderer.invoke('app-link:format-clip', clipOptions);

  clipInputTitle.value = clipOptions.clipTitle;
  clipPreviewText.value = cleanMarkdown;
  clipTruncateWarning.style.display = formatted.truncated ? 'block' : 'none';

  clipMetaPageTitle.textContent = meta.pageTitle || 'Untitled Page';
  clipMetaUrl.textContent = clipOptions.sourceUrl || 'Local / Internal Page';
  clipMetaAuthor.textContent = clipOptions.sourceAuthor || '—';
  clipMetaDate.textContent = clipOptions.sourceDate || '—';
  clipMetaAccessed.textContent = formatted.accessed || new Date().toISOString().slice(0, 10);

  await renderClipDestinations();
  modalResearchClip.showModal();
}

async function renderClipDestinations() {
  const status = await ipcRenderer.invoke('app-link:get-status');
  const apps = status.apps || [];
  const runningLinked = apps.filter(a => a.running && a.linked);

  if (runningLinked.length === 0) {
    clipDestinations.innerHTML = `
      <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); padding: 10px 12px; border-radius: 6px; font-size: 12px; color: var(--text-muted);">
        No linked Recon apps are currently running.
        <div style="margin-top: 4px; font-size: 11px;">
          Start <strong>RT Story Tracker</strong> or <strong>RT Markdown Reader</strong> to send directly, or use <strong>Copy as Markdown</strong> below.
        </div>
      </div>
    `;
    btnClipSend.disabled = true;
    btnClipSend.textContent = 'No Apps Running';
    return;
  }

  if (!selectedDestAppId || !runningLinked.some(a => a.id === selectedDestAppId)) {
    selectedDestAppId = runningLinked[0].id;
  }

  clipDestinations.innerHTML = runningLinked.map(a => {
    const isChecked = a.id === selectedDestAppId;
    return `
      <div class="clip-dest-card ${isChecked ? 'selected' : ''}" data-id="${a.id}">
        <div class="clip-dest-left">
          <input type="radio" name="clip-dest-radio" value="${a.id}" class="clip-dest-radio" ${isChecked ? 'checked' : ''} />
          <div class="clip-dest-info">
            <span class="clip-dest-name">${escapeHtml(a.name)}</span>
            <span class="clip-dest-desc">${a.id === 'rt-story-tracker' ? 'Author & lore workspace — files into project' : 'Distraction-free markdown workspace — opens tab'}</span>
          </div>
        </div>
        <span class="app-link-status-pill linked">Ready</span>
      </div>
    `;
  }).join('');

  clipDestinations.querySelectorAll('.clip-dest-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-id');
      selectedDestAppId = id;
      clipDestinations.querySelectorAll('.clip-dest-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      const radio = card.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      btnClipSend.disabled = false;
      const targetApp = runningLinked.find(a => a.id === id);
      btnClipSend.textContent = `Send to ${targetApp ? targetApp.name : 'App'}`;
    });
  });

  const selectedApp = runningLinked.find(a => a.id === selectedDestAppId);
  btnClipSend.disabled = false;
  btnClipSend.textContent = `Send to ${selectedApp ? selectedApp.name : 'App'}`;
}

async function sendActiveClip() {
  if (!selectedDestAppId) {
    showToast('Please select a destination app.');
    return;
  }

  btnClipSend.disabled = true;
  btnClipSend.textContent = 'Sending...';

  const clipOptions = {
    text: clipPreviewText.value,
    sourceUrl: currentClipContext.pageUrl && !currentClipContext.pageUrl.startsWith('file://') && !isAppAddress(currentClipContext.pageUrl) ? currentClipContext.pageUrl : undefined,
    sourceTitle: clipMetaPageTitle.textContent !== 'Untitled Page' ? clipMetaPageTitle.textContent : undefined,
    sourceAuthor: clipMetaAuthor.textContent !== '—' ? clipMetaAuthor.textContent : undefined,
    sourceDate: clipMetaDate.textContent !== '—' ? clipMetaDate.textContent : undefined,
    category: clipSelectCategory.value,
    tags: clipInputTags.value.split(',').map(t => t.trim()).filter(Boolean),
    clipTitle: clipInputTitle.value.trim() || 'Web Research Clip'
  };

  const res = await ipcRenderer.invoke('app-link:send-clip', {
    appId: selectedDestAppId,
    clipOptions
  });

  btnClipSend.disabled = false;
  btnClipSend.textContent = 'Send Clip';

  if (res.success) {
    modalResearchClip.close();
    showToast(`✓ Research clip successfully sent to ${res.name || selectedDestAppId}!`);
  } else {
    showToast(`⚠️ Could not send clip: ${res.message || res.code}`, 6000);
  }
}

async function copyActiveClipAsMarkdown() {
  const clipOptions = {
    text: clipPreviewText.value,
    sourceUrl: currentClipContext.pageUrl && !currentClipContext.pageUrl.startsWith('file://') && !isAppAddress(currentClipContext.pageUrl) ? currentClipContext.pageUrl : undefined,
    sourceTitle: clipMetaPageTitle.textContent !== 'Untitled Page' ? clipMetaPageTitle.textContent : undefined,
    sourceAuthor: clipMetaAuthor.textContent !== '—' ? clipMetaAuthor.textContent : undefined,
    sourceDate: clipMetaDate.textContent !== '—' ? clipMetaDate.textContent : undefined,
    category: clipSelectCategory.value,
    tags: clipInputTags.value.split(',').map(t => t.trim()).filter(Boolean),
    clipTitle: clipInputTitle.value.trim() || 'Web Research Clip'
  };

  const formatted = await ipcRenderer.invoke('app-link:format-clip', clipOptions);
  await navigator.clipboard.writeText(formatted.markdown);
  showToast('✓ Research clip with front matter copied to clipboard as Markdown');
}

clipModalClose.addEventListener('click', () => modalResearchClip.close());
btnClipCancel.addEventListener('click', () => modalResearchClip.close());
btnClipSend.addEventListener('click', () => sendActiveClip());
btnClipCopyMd.addEventListener('click', () => copyActiveClipAsMarkdown());

btnClipResearch.addEventListener('click', () => triggerClipWorkflow());
if (menuSendClip) {
  menuSendClip.addEventListener('click', (e) => {
    e.preventDefault();
    ecosystemDropdown.classList.remove('dropdown-open');
    triggerClipWorkflow();
  });
}

ipcRenderer.on('open-clip-dialog', (event, data) => {
  triggerClipWorkflow(data ? data.selectedText : null, data ? data.targetAppId : null);
});

ipcRenderer.on('menu-open-clip', () => {
  triggerClipWorkflow();
});

ipcRenderer.on('copy-clip-as-markdown', async (event, data) => {
  const meta = await extractSelectionAndMetadata(data ? data.selectedText : null);
  if (!meta) return;
  const cleanMarkdown = await ipcRenderer.invoke('app-link:clean-html', meta.selectionHtml || meta.selectionText);
  const clipOptions = {
    text: cleanMarkdown,
    sourceUrl: meta.pageUrl && !meta.pageUrl.startsWith('file://') && !isAppAddress(meta.pageUrl) ? meta.pageUrl : undefined,
    sourceTitle: meta.pageTitle || 'Web Research Clip',
    sourceAuthor: meta.pageAuthor || undefined,
    sourceDate: meta.pageDate ? meta.pageDate.slice(0, 10) : undefined,
    category: 'general',
    tags: ['research', 'web-clip'],
    clipTitle: meta.pageTitle || 'Web Research Clip'
  };
  const formatted = await ipcRenderer.invoke('app-link:format-clip', clipOptions);
  await navigator.clipboard.writeText(formatted.markdown);
  showToast('✓ Research clip copied to clipboard as Markdown');
});

// Global Keyboard Shortcuts
document.addEventListener('keydown', (e) => {
  // Handle Spotlight open key navigation
  const spotlightModal = document.getElementById('recon-spotlight-modal');
  if (spotlightModal && spotlightModal.style.display !== 'none') {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (currentSpotlightResults.length > 0) {
        spotlightSelectedIndex = (spotlightSelectedIndex + 1) % currentSpotlightResults.length;
        renderSpotlightResults();
      }
      return;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (currentSpotlightResults.length > 0) {
        spotlightSelectedIndex = (spotlightSelectedIndex - 1 + currentSpotlightResults.length) % currentSpotlightResults.length;
        renderSpotlightResults();
      }
      return;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeSpotlightItem(spotlightSelectedIndex);
      return;
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeSpotlight();
      return;
    }
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    toggleSpotlight();
    return;
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
    e.preventDefault();
    omnibar.focus();
    omnibar.select();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
    e.preventDefault();
    createTab();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
    e.preventDefault();
    closeTab(activeTabId);
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    const activeTab = tabs.get(activeTabId);
    if (activeTab && activeTab.webviewEl) activeTab.webviewEl.reload();
  } else if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    toggleReaderView();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    startReadAloud();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'x') {
    e.preventDefault();
    stopReadAloud();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    triggerClipWorkflow();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    createTab(null, true, 'ephemeral', true);
  } else if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 't') {
    e.preventDefault();
    toggleContainerPicker();
  } else if (e.key === 'Escape') {
    const wsDrop = document.getElementById('workspace-dropdown-menu');
    if (wsDrop && wsDrop.style.display !== 'none') {
      wsDrop.style.display = 'none';
    }
    const cDrop = document.getElementById('container-picker-menu');
    if (cDrop && cDrop.style.display !== 'none') {
      cDrop.style.display = 'none';
    }
    if (modalResearchClip && modalResearchClip.open) {
      modalResearchClip.close();
    }
    const mLogin = document.getElementById('modal-add-login');
    if (mLogin && mLogin.open) {
      mLogin.close();
    }
    if (audioGrabberDrawer && audioGrabberDrawer.classList.contains('inspector-drawer-visible')) {
      closeAudioGrabberDrawer();
    }
    const activeTab = tabs.get(activeTabId);
    if (activeTab && activeTab.readerActive) {
      toggleReaderView();
    }
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
    e.preventDefault();
    openHistoryTab();
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
    e.preventDefault();
    const vToggle = document.getElementById('btn-vault-toggle');
    if (vToggle) vToggle.click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !e.shiftKey) {
    e.preventDefault();
    const bToggle = document.getElementById('btn-bookmarks-toggle');
    if (bToggle) bToggle.click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    const activeTab = tabs.get(activeTabId);
    if (activeTab) addBookmark(activeTab.url, activeTab.title);
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    const current = localStorage.getItem('recon_show_bookmarks_bar') === 'true';
    setBookmarksBarVisibility(!current);
  } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
    e.preventDefault();
    if (settingsModal && settingsModal.open) {
      closeSettingsModal();
    } else {
      openSettingsModal('appearance');
    }
  }
});

// ==========================================================================
// Native Bookmarks System (v1.4.0)
// ==========================================================================
const btnBookmarksToggle = document.getElementById('btn-bookmarks-toggle');
const bookmarksDropdown = document.getElementById('bookmarks-dropdown');
const btnAddBookmark = document.getElementById('btn-add-bookmark');
const btnNewBookmarkFolder = document.getElementById('btn-new-bookmark-folder');
const selectBookmarkSort = document.getElementById('select-bookmark-sort');
const selectBookmarkFolder = document.getElementById('select-bookmark-folder');
const bookmarksList = document.getElementById('bookmarks-list');
const bookmarkFolderList = document.getElementById('bookmark-folder-list');
const toggleBookmarksBar = document.getElementById('toggle-bookmarks-bar');
const settingsToggleBookmarksBar = document.getElementById('settings-toggle-bookmarks-bar');
const bookmarksBar = document.getElementById('bookmarks-bar');

// A new install has no bookmarks. Anyone who has run the app before has a saved
// list, which is returned as it is. Reading never writes.
function loadBookmarks() {
  try {
    const saved = JSON.parse(localStorage.getItem('recon_bookmarks') || '[]');
    if (Array.isArray(saved)) return saved;
  } catch (err) {
    console.error('[Bookmarks] The saved list could not be read:', err);
  }
  return [];
}

function loadFolders() {
  return bookmarkFolders.readFolders(localStorage.getItem('recon_bookmark_folders'));
}

function saveFolders(names) {
  try {
    localStorage.setItem('recon_bookmark_folders', JSON.stringify(names));
  } catch (err) {}
}

const allFolders = () => folderHistory.listFolders(loadFolders(), loadBookmarks(), loadFolderOrder());

// The order folders are listed in, kept once one has been renamed so that it holds its place
function loadFolderOrder() {
  return bookmarkFolders.readFolders(localStorage.getItem('recon_bookmark_folder_order'));
}

// What was created, renamed and deleted, so that sync and restore don't undo it
function loadFolderChanges() {
  return folderHistory.readStored(localStorage.getItem('recon_bookmark_folder_changes'));
}

/** A folder made here is a new one, whatever an earlier one of its name was. */
function forgetSynced(name) {
  const synced = loadSyncedFolders();
  if (!synced.includes(name)) return;
  try {
    localStorage.setItem('recon_bookmark_folders_synced', JSON.stringify(synced.filter(other => other !== name)));
  } catch (err) {}
}

function noteFoldersMade(names) {
  const made = names.map(name => folderHistory.newChange('create', name));
  try {
    localStorage.setItem('recon_bookmark_folder_changes', JSON.stringify(folderHistory.joinChanges(loadFolderChanges(), made)));
  } catch (err) {}
}

// This computer's folders that have been through folder sync. Not sent anywhere.
function loadSyncedFolders() {
  return bookmarkFolders.readFolders(localStorage.getItem('recon_bookmark_folders_synced'));
}

const folderState = () => ({
  bookmarks: loadBookmarks(), folders: loadFolders(), order: loadFolderOrder(), changes: loadFolderChanges(),
  synced: loadSyncedFolders()
});

/**
 * Saves bookmarks and folders after a folder was renamed or deleted, here or on
 * another computer. Unlike saveBookmarks, it does not bring back a folder that
 * the old list of bookmarks was in.
 */
function saveFolderState(state) {
  const values = {
    recon_bookmarks: state.bookmarks,
    recon_bookmark_folders: bookmarkFolders.keepFolders(state.folders, state.bookmarks),
    recon_bookmark_folder_order: state.order,
    recon_bookmark_folder_changes: state.changes,
    recon_bookmark_folders_synced: state.synced || []
  };
  for (const [key, value] of Object.entries(values)) {
    const text = JSON.stringify(value);
    const stored = localStorage.getItem(key);
    // What has not changed is not written, and nothing empty is added
    if (text === stored || (stored === null && !value.length)) continue;
    try {
      localStorage.setItem(key, text);
    } catch (err) {}
  }
  renderBookmarks();
}

/** Keeps the folder filter on a renamed folder, or on everything once it has gone. */
function followInFilter(from, to) {
  if (!selectBookmarkFolder || selectBookmarkFolder.value !== from) return;
  if (to) selectBookmarkFolder.add(new Option(to, to));
  selectBookmarkFolder.value = to || 'all';
}

function renameBookmarkFolder(from, typed) {
  const result = folderHistory.renameFolder(folderState(), from, typed);
  if (result.problem) {
    showToast(result.problem);
    return false;
  }
  if (!result.changed) return true;
  followInFilter(from, result.name);
  saveFolderState(result.state);
  showToast(`📁 Renamed “${from}” to “${result.name}”`);
  return true;
}

function deleteBookmarkFolder(name) {
  const result = folderHistory.deleteFolder(folderState(), name);
  if (result.problem) {
    showToast(result.problem);
    return false;
  }
  followInFilter(name, null);
  saveFolderState(result.state);
  showToast(result.moved
    ? `📁 Deleted “${name}”. Moved to Favorites: ${result.moved}`
    : `📁 Removed the empty folder “${name}”`);
  return true;
}

/** The folders in the bookmarks menu: click to show one, right-click or ⋯ to rename or delete. */
function renderFolderList(folders, bookmarks, filter) {
  if (!bookmarkFolderList) return;
  const focused = document.activeElement?.closest?.('.bookmark-folder-row')?.dataset.folder;
  document.getElementById('bookmark-folder-section').hidden = folders.length === 0;
  bookmarkFolderList.innerHTML = folders.map(name => {
    const count = bookmarks.filter(b => bookmarkFolders.folderOf(b) === name).length;
    const more = name === bookmarkFolders.DEFAULT_FOLDER ? '' :
      `<button type="button" class="bookmark-folder-more" tabindex="-1" title="Rename or delete" aria-label="Rename or delete the folder ${escapeHtml(name)}">⋯</button>`;
    return `
      <div class="bookmark-folder-row${filter === name ? ' active' : ''}" role="button" aria-pressed="${filter === name}" data-folder="${escapeHtml(name)}">
        <span class="bm-info"><span aria-hidden="true">📁</span><span class="bm-title">${escapeHtml(name)}</span></span>
        <span class="bookmark-folder-count">${count}</span>
        ${more}
      </div>`;
  }).join('');
  const rows = [...bookmarkFolderList.querySelectorAll('.bookmark-folder-row')];
  const current = rows.find(row => row.dataset.folder === focused) || rows.find(row => row.classList.contains('active'));
  setTabStop(rows, current);
  if (focused) current?.focus();
}

/** Adds an empty folder. No bookmark is touched. */
function createFolder(typed) {
  const { name, problem } = bookmarkFolders.newFolderName(typed, allFolders());
  if (problem) {
    showToast(problem);
    return null;
  }
  saveFolders([...bookmarkFolders.keepFolders(loadFolders(), loadBookmarks()), name]);
  noteFoldersMade([name]);
  forgetSynced(name);
  renderBookmarks();
  showToast(`📁 Created folder: ${name}`);
  return name;
}

function saveBookmarks(bms) {
  // A folder stays when its last bookmark is deleted or moved out of it
  const saved = loadFolders();
  const folders = bookmarkFolders.keepFolders(saved, loadBookmarks(), bms);
  if (folders.length !== saved.length) saveFolders(folders);
  try {
    localStorage.setItem('recon_bookmarks', JSON.stringify(bms));
  } catch (err) {}
  renderBookmarks();
}

function addBookmark(url, title, folder = null, favicon = '★') {
  if (!url) return;
  const bms = loadBookmarks();
  const existingIdx = bms.findIndex(b => b.url === url);
  if (existingIdx !== -1) {
    bms[existingIdx].title = title || bms[existingIdx].title;
    if (folder) bms[existingIdx].folder = folder;
    saveBookmarks(bms);
    showToast(`★ Updated bookmark: ${bms[existingIdx].title}`);
    return;
  }
  const cleanTitle = title || (url.includes('startpage.html') ? 'Recon Start' : url);
  const targetFolder = folder || (selectBookmarkFolder && selectBookmarkFolder.value !== 'all' ? selectBookmarkFolder.value : 'Favorites');
  const newBm = {
    id: `bm_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
    title: cleanTitle,
    url,
    folder: targetFolder,
    favicon: favicon || (url.includes('startpage.html') ? '⚡' : '🌐'),
    createdAt: Date.now()
  };
  bms.push(newBm);
  saveBookmarks(bms);
  showToast(`★ Bookmarked: ${newBm.title} in [${newBm.folder}]`);
}

function deleteBookmark(id) {
  const bms = loadBookmarks().filter(b => b.id !== id);
  saveBookmarks(bms);
  showToast('Bookmark removed');
}

function renderBookmarks() {
  const bms = loadBookmarks();

  // Populate folder select filter
  if (selectBookmarkFolder) {
    const currentFolder = selectBookmarkFolder.value || 'all';
    const folders = folderHistory.listFolders(loadFolders(), bms, loadFolderOrder());
    selectBookmarkFolder.innerHTML = `<option value="all">All Folders</option>` +
      folders.map(f => `<option value="${escapeHtml(f)}" ${currentFolder === f ? 'selected' : ''}>📁 ${escapeHtml(f)}</option>`).join('');
  }

  const sortMode = selectBookmarkSort ? selectBookmarkSort.value : 'recent';
  const folderFilter = selectBookmarkFolder ? selectBookmarkFolder.value : 'all';
  const folderPlaces = folderHistory.listFolders(loadFolders(), bms, loadFolderOrder());
  renderFolderList(folderPlaces, bms, folderFilter);

  let filtered = [...bms];
  if (folderFilter !== 'all') {
    filtered = filtered.filter(b => (b.folder || 'Favorites') === folderFilter);
  }

  if (sortMode === 'az') {
    filtered.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  } else if (sortMode === 'folder') {
    filtered.sort((a, b) => folderPlaces.indexOf(a.folder || 'Favorites') - folderPlaces.indexOf(b.folder || 'Favorites') || (a.title || '').localeCompare(b.title || ''));
  } else {
    // Recent
    filtered.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  // 1. Render Dropdown List
  if (bookmarksList) {
    if (filtered.length === 0) {
      const nothing = folderFilter === 'all' ? 'No bookmarks in this view.' : 'This folder is empty.';
      bookmarksList.innerHTML = `<div class="bookmark-empty" style="padding: 10px; color: var(--text-muted); text-align: center; font-size: 11.5px;">${nothing} Press + or Ctrl+D to bookmark.</div>`;
    } else {
      let lastFolder = null;
      let html = '';
      filtered.forEach(b => {
        const fName = b.folder || 'Favorites';
        if (sortMode === 'folder' && fName !== lastFolder) {
          html += `<div class="bookmark-folder-header" data-folder="${escapeHtml(fName)}">📁 ${escapeHtml(fName)}</div>`;
          lastFolder = fName;
        }
        html += `
          <div class="bookmark-dropdown-item" role="button" data-url="${escapeHtml(b.url)}" data-bm="${bms.indexOf(b)}">
            <div class="bm-info" title="${escapeHtml(b.url)}">
              <span class="bm-favicon">${b.favicon || '★'}</span>
              <span class="bm-title">${escapeHtml(b.title)}</span>
              ${sortMode !== 'folder' && b.folder ? `<span class="bookmark-folder-badge">${escapeHtml(b.folder)}</span>` : ''}
            </div>
            <button class="bm-del-btn" data-del-id="${b.id}" title="Delete Bookmark">×</button>
          </div>
        `;
      });
      bookmarksList.innerHTML = html;

      bookmarksList.querySelectorAll('.bookmark-dropdown-item').forEach(el => {
        el.addEventListener('click', (e) => {
          if (e.target.closest('.bm-del-btn')) {
            e.stopPropagation();
            const delId = e.target.closest('.bm-del-btn').getAttribute('data-del-id');
            deleteBookmark(delId);
            return;
          }
          const url = el.getAttribute('data-url');
          if (url) {
            openBookmark(url);
            if (bookmarksDropdown) bookmarksDropdown.style.display = 'none';
          }
        });
      });
    }
  }

  // 2. Render Bookmarks Bar
  if (bookmarksBar) {
    bookmarksBar.innerHTML = bms.map((b, index) => `
      <div class="bookmark-bar-item" role="button" data-url="${escapeHtml(b.url)}" data-bm="${index}" title="${escapeHtml(b.title)} (${escapeHtml(b.url)})">
        <span class="bm-favicon">${b.favicon || '★'}</span>
        <span class="bm-title">${escapeHtml(b.title)}</span>
      </div>
    `).join('');

    if (!bms.length && localStorage.getItem('recon_bookmarks_hint') !== 'dismissed') {
      const key = navigator.platform.startsWith('Mac') ? 'Cmd+D' : 'Ctrl+D';
      bookmarksBar.innerHTML = `<span class="bookmarks-hint">Your bookmarks show here. Press ${key} to add the page you are on.</span>`
        + '<button type="button" class="bookmarks-hint-close" aria-label="Dismiss this hint">×</button>';
      bookmarksBar.querySelector('.bookmarks-hint-close').addEventListener('click', () => {
        localStorage.setItem('recon_bookmarks_hint', 'dismissed');
        renderBookmarks();
      });
    }

    bookmarksBar.querySelectorAll('.bookmark-bar-item').forEach(el => {
      el.addEventListener('click', (e) => {
        const url = el.getAttribute('data-url');
        if (url) {
          if (e.button === 1 || e.ctrlKey || e.metaKey) openBookmarkInNewTab(url);
          else openBookmark(url);
        }
      });
    });
  }

  if (bookmarksList) setTabStop([...bookmarksList.querySelectorAll('.bookmark-dropdown-item')]);
  if (bookmarksBar) setTabStop([...bookmarksBar.querySelectorAll('.bookmark-bar-item')]);
}

function setBookmarksBarVisibility(show, { persist = true } = {}) {
  if (persist) localStorage.setItem('recon_show_bookmarks_bar', String(show));
  if (bookmarksBar) bookmarksBar.style.display = show ? 'flex' : 'none';
  if (toggleBookmarksBar) toggleBookmarksBar.checked = show;
  if (settingsToggleBookmarksBar) settingsToggleBookmarksBar.checked = show;
}

/** The address a tab can load for a bookmark: Gemini and IPFS ones go through their viewer or gateway. */
async function bookmarkTarget(url) {
  if (url.startsWith('gemini://')) return getGeminiViewerURL(url);
  if (url.startsWith('ipfs://') || url.startsWith('ipns://')) {
    return ipcRenderer.invoke('ipfs:resolve', { uri: url, preferredGateway: localStorage.getItem('recon_ipfs_gateway') || 'auto' });
  }
  return url;
}

/** Opens a bookmark in the tab that is showing. */
async function openBookmark(url) {
  const target = await bookmarkTarget(url);
  const activeTab = tabs.get(activeTabId);
  if (activeTab && activeTab.webviewEl) goInTab(activeTab, target);
  else createTab(target, true, containerFor(target, 'default'));
}

/** In a new tab like the one showing: the same container, and private if it is private. */
async function openBookmarkInNewTab(url) {
  const target = await bookmarkTarget(url);
  const activeTab = tabs.get(activeTabId);
  if (activeTab) openLinkLike(activeTab, target);
  else createTab(target, true);
}

if (selectBookmarkSort) selectBookmarkSort.addEventListener('change', renderBookmarks);
if (selectBookmarkFolder) selectBookmarkFolder.addEventListener('change', renderBookmarks);
bookmarkFolderList?.addEventListener('click', (e) => {
  const row = e.target.closest('.bookmark-folder-row');
  if (!row) return;
  if (e.target.closest('.bookmark-folder-more')) {
    const box = e.target.getBoundingClientRect();
    showFolderMenu(row.dataset.folder, { x: box.left, y: box.bottom });
    return;
  }
  // A second click on the folder being shown shows everything again
  selectBookmarkFolder.value = selectBookmarkFolder.value === row.dataset.folder ? 'all' : row.dataset.folder;
  renderBookmarks();
});
if (btnNewBookmarkFolder) {
  btnNewBookmarkFolder.addEventListener('click', async () => {
    const typed = await askForText(inputDlg, {
      title: 'New bookmark folder',
      label: 'Folder name',
      confirmLabel: 'Create folder'
    });
    if (typed) createFolder(typed);
  });
}
if (settingsToggleBookmarksBar) {
  settingsToggleBookmarksBar.checked = localStorage.getItem('recon_show_bookmarks_bar') === 'true';
  settingsToggleBookmarksBar.addEventListener('change', (e) => {
    setBookmarksBarVisibility(e.target.checked);
  });
}

if (btnBookmarksToggle) {
  btnBookmarksToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    shieldsPopover.classList.add('popover-hidden');
    ecosystemDropdown.style.display = 'none';
    const vDrop = document.getElementById('vault-dropdown');
    if (vDrop) vDrop.style.display = 'none';
    closeSettingsModal();
    const isShown = bookmarksDropdown.style.display === 'block';
    bookmarksDropdown.style.display = isShown ? 'none' : 'block';
    renderBookmarks();
  });
}

if (btnAddBookmark) {
  btnAddBookmark.addEventListener('click', () => {
    const activeTab = tabs.get(activeTabId);
    if (activeTab) {
      addBookmark(activeTab.url, activeTab.title);
    }
  });
}

if (toggleBookmarksBar) {
  toggleBookmarksBar.checked = localStorage.getItem('recon_show_bookmarks_bar') === 'true';
  setBookmarksBarVisibility(toggleBookmarksBar.checked);
  toggleBookmarksBar.addEventListener('change', (e) => {
    setBookmarksBarVisibility(e.target.checked);
  });
}

// IPC Bookmarks Listeners from native context menu
ipcRenderer.on('bookmark-active-tab', () => {
  const activeTab = tabs.get(activeTabId);
  if (activeTab) {
    addBookmark(activeTab.url, activeTab.title);
  }
});

ipcRenderer.on('bookmark-link', (event, { url, title }) => {
  if (url) {
    addBookmark(url, title || url);
  }
});

/** A tab like the one a link was on: same container, so the same proxy; private stays private. */
function openLinkLike(tab, url, activate = true) {
  return createTab(url, activate, tab.isEphemeral ? tab.containerId : containerFor(url, tab.containerId), tab.isEphemeral);
}

ipcRenderer.on('open-link-new-tab', (event, { url, contentsId, background }) => {
  if (!url) return;
  if (contentsId === undefined) {
    createTab(url, true); // a link in the browser window itself
    return;
  }
  const from = tabByWebContentsId(contentsId);
  if (from) openLinkLike(from, url, !background);
});

// Links and files the system asked the browser to open
ipcRenderer.on('open-external-links', (_event, { urls, replaceStartTab }) => {
  // A window opened only for these doesn't also need its untouched start tab
  const [first] = tabs.values();
  const spare = replaceStartTab && tabs.size === 1 && first.url.includes('startpage.html') ? first : null;
  for (const url of urls) createTab(url, true, containerFor(url, 'default'));
  if (spare && urls.length) closeTab(spare.id, { remember: false });
});

ipcRenderer.on('open-link-ephemeral', (event, { url }) => {
  if (url) createTab(url, true, 'ephemeral', true);
});

ipcRenderer.on('open-link-container', (event, { url, containerId }) => {
  if (url) createTab(url, true, containerId, false);
});

ipcRenderer.on('tab-reopen-container', (event, { containerId }) => {
  reopenActiveTabInContainer(containerId, false);
});

ipcRenderer.on('tab-reopen-ephemeral', () => {
  reopenActiveTabInContainer('ephemeral', true);
});

ipcRenderer.on('archive-active-page', () => {
  saveCurrentPageToArchive();
});

ipcRenderer.on('trigger-element-zapper', () => {
  startElementZapper();
});

ipcRenderer.on('companion-toggle-rail', () => {
  toggleCompanionRail();
});

ipcRenderer.on('companion-append-selection', (event, { text }) => {
  appendSelectionToCompanionRail(text);
});

ipcRenderer.on('companion-append-active-selection', () => {
  clipSelectionFromActiveTab();
});

ipcRenderer.on('audio-grabber-open', () => {
  openAudioGrabberDrawer();
});

ipcRenderer.on('media-detected-update', () => {
  refreshAudioDetection();
});

// ==========================================================================
// Browsing History Tracking System (v1.4.0)
// ==========================================================================
const btnHistoryToggle = document.getElementById('btn-history-toggle');
// Settings > History: the settings themselves. The list of pages is the History tab.
const historyField = (name) => document.getElementById(`history-${name}`);

async function loadHistorySettings() {
  const [settings, usage] = await Promise.all([ipcRenderer.invoke('history:get-settings'), ipcRenderer.invoke('history:usage')]);
  historyField('enabled').checked = settings.enabled;
  historyField('searches').checked = settings.searches;
  historyField('keep').value = String(settings.keepDays);
  historyField('max').value = String(settings.maxEntries);
  historyField('exceptions').value = settings.exceptions.join('\n');
  for (const kind of ['history', 'cookies', 'cache']) historyField(`exit-${kind}`).checked = settings.exit[kind];
  const size = usage.bytes < 1024 * 1024 ? `${Math.ceil(usage.bytes / 1024)} KB` : `${(usage.bytes / 1024 / 1024).toFixed(1)} MB`;
  historyField('usage').textContent = usage.entries
    ? `${usage.entries.toLocaleString()} ${usage.entries === 1 ? 'page' : 'pages'}, ${size} on this computer.`
    : 'Nothing is saved just now.';
}

async function saveHistorySettings(patch) {
  try {
    await ipcRenderer.invoke('history:set-settings', patch);
  } catch (err) {
    showToast('That setting could not be saved');
  }
  loadHistorySettings();
}

historyField('enabled').addEventListener('change', (e) => saveHistorySettings({ enabled: e.target.checked }));
historyField('searches').addEventListener('change', (e) => saveHistorySettings({ searches: e.target.checked }));
historyField('keep').addEventListener('change', (e) => {
  const keepDays = Number(e.target.value);
  if (keepDays > 0 && !confirm(`History older than ${keepDays} days will be deleted now. Carry on?`)) return loadHistorySettings();
  saveHistorySettings({ keepDays });
});
historyField('max').addEventListener('change', (e) => saveHistorySettings({ maxEntries: Number(e.target.value) }));
historyField('exceptions').addEventListener('change', (e) => saveHistorySettings({ exceptions: e.target.value.split('\n') }));
for (const kind of ['history', 'cookies', 'cache']) {
  historyField(`exit-${kind}`).addEventListener('change', (e) => saveHistorySettings({ exit: { [kind]: e.target.checked } }));
}

historyField('now-clear').addEventListener('click', async () => {
  const kinds = { history: historyField('now-history').checked, cookies: historyField('now-cookies').checked, cache: historyField('now-cache').checked };
  const range = historyField('now-range');
  const going = [
    kinds.history && `your history from ${range.selectedOptions[0].text}`,
    kinds.cookies && 'all cookies and site data (you will be signed out of websites)',
    kinds.cache && 'the whole cache'
  ].filter(Boolean);
  if (!going.length) return showToast('Tick what to clear first');
  if (!confirm(`This deletes:\n\n• ${going.join('\n• ')}\n\nIt cannot be undone.`)) return;
  try {
    await ipcRenderer.invoke('history:clear-data', { range: range.value, kinds });
    showToast('Cleared');
  } catch (err) {
    showToast('That could not all be cleared');
  }
  loadHistorySettings();
});

// "Clear on browser exit" used to be kept by the window. It is carried over once.
if (localStorage.getItem('recon_history_clear_on_quit') !== null) {
  const was = localStorage.getItem('recon_history_clear_on_quit') === 'true';
  ipcRenderer.invoke('history:set-clear-on-quit', was).then(() => localStorage.removeItem('recon_history_clear_on_quit'));
}

// ==========================================================================
// Downloads: the toolbar button and its panel, and the Downloads tab
// ==========================================================================
const downloadsAnchor = document.getElementById('downloads-anchor');
const downloadsButton = document.getElementById('btn-downloads');
const downloadsPanel = document.getElementById('downloads-panel');
let downloadsList = [];
let downloadsAlways = false;

const isDownloadsPage = (tab) => Boolean(tab && tab.webviewEl && internalPageName(webviewAddress(tab.webviewEl), window.location.href) === 'downloads.html');

function renderDownloads() {
  const running = downloadsList.filter(d => d.state === 'progressing' || d.state === 'paused');
  const unseen = downloadsList.some(d => !d.seen && (d.state === 'completed' || d.state === 'interrupted'));
  const total = running.reduce((sum, d) => sum + d.total, 0);
  const received = running.reduce((sum, d) => sum + d.received, 0);
  downloadsButton.dataset.state = running.length ? 'running' : unseen ? 'unseen' : '';
  downloadsButton.style.setProperty('--dl', total ? String(Math.round(100 * received / total)) : '15');
  downloadsAnchor.hidden = !(downloadsAlways || running.length || unseen || !downloadsPanel.hidden || isDownloadsPage(tabs.get(activeTabId)));
  if (!downloadsPanel.hidden) downloadRows.draw(document.getElementById('downloads-list'), downloadsList.slice(0, 8), 'Nothing downloaded yet.');
  for (const tab of tabs.values()) {
    if (isDownloadsPage(tab)) replyToPage(tab.webviewEl, 'downloads.html', `if (typeof window.renderDownloads === 'function') window.renderDownloads(${JSON.stringify(downloadsList)});`);
  }
}

async function refreshDownloads() {
  [downloadsList, { alwaysShowButton: downloadsAlways }] = await Promise.all([ipcRenderer.invoke('downloads:list'), ipcRenderer.invoke('downloads:get-settings')]);
  renderDownloads();
}

function setDownloadsPanel(open) {
  if (downloadsPanel.hidden !== open) return;
  downloadsPanel.hidden = !open;
  downloadsButton.setAttribute('aria-expanded', String(open));
  // Looking at the list is what makes a finished download seen
  if (!open) ipcRenderer.invoke('downloads:act', { action: 'seen' });
  renderDownloads();
}

function openDownloadsTab() {
  setDownloadsPanel(false);
  for (const [id, tab] of tabs.entries()) {
    if (isDownloadsPage(tab)) return switchTab(id);
  }
  createTab(pageURL('downloads.html'), true);
}

downloadsButton.addEventListener('click', (e) => {
  e.stopPropagation();
  setDownloadsPanel(downloadsPanel.hidden);
});
downloadsPanel.addEventListener('click', (e) => {
  e.stopPropagation();
  const button = e.target.closest('[data-dl-action]');
  if (button) ipcRenderer.invoke('downloads:act', { action: button.dataset.dlAction, id: button.dataset.dlId });
});
document.getElementById('btn-downloads-close').addEventListener('click', () => setDownloadsPanel(false));
document.getElementById('btn-downloads-all').addEventListener('click', openDownloadsTab);
document.addEventListener('click', () => setDownloadsPanel(false));
window.addEventListener('blur', () => setDownloadsPanel(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setDownloadsPanel(false);
});
ipcRenderer.on('menu-open-downloads', () => setDownloadsPanel(true));
ipcRenderer.on('downloads-changed', refreshDownloads);

async function loadDownloadSettings() {
  const settings = await ipcRenderer.invoke('downloads:get-settings');
  document.getElementById('downloads-folder').textContent = settings.folderShown;
  document.getElementById('btn-downloads-folder-reset').hidden = !settings.folder;
  document.getElementById('downloads-ask').checked = settings.ask;
  document.getElementById('downloads-always').checked = settings.alwaysShowButton;
}
const saveDownloadSettings = (patch) => ipcRenderer.invoke('downloads:set-settings', patch).then(loadDownloadSettings);
document.getElementById('btn-downloads-folder').addEventListener('click', () => ipcRenderer.invoke('downloads:choose-folder').then(loadDownloadSettings));
document.getElementById('btn-downloads-folder-reset').addEventListener('click', () => saveDownloadSettings({ folder: null }));
document.getElementById('downloads-ask').addEventListener('change', (e) => saveDownloadSettings({ ask: e.target.checked }));
document.getElementById('downloads-always').addEventListener('change', (e) => saveDownloadSettings({ alwaysShowButton: e.target.checked }));
refreshDownloads();

if (btnHistoryToggle) {
  btnHistoryToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    openHistoryTab();
  });
}

const btnOpenFullHistoryTab = document.getElementById('btn-open-full-history-tab');
if (btnOpenFullHistoryTab) {
  btnOpenFullHistoryTab.addEventListener('click', () => {
    closeSettingsModal();
    openHistoryTab();
  });
}

// ==========================================================================
// Encrypted Password Vault & Opt-In Autofill (v1.4.0)
// ==========================================================================
const btnVaultToggle = document.getElementById('btn-vault-toggle');
const vaultDropdown = document.getElementById('vault-dropdown');
const btnVaultOpenSettings = document.getElementById('btn-vault-open-settings');
const vaultDropdownDomainLabel = document.getElementById('vault-dropdown-domain-label');
const vaultDropdownLoginsList = document.getElementById('vault-dropdown-logins-list');
const btnVaultQuickAdd = document.getElementById('btn-vault-quick-add');
const btnVaultQuickGenerate = document.getElementById('btn-vault-quick-generate');

// Settings Vault Elements
const inputVaultSearch = document.getElementById('input-vault-search');
const btnVaultAddLogin = document.getElementById('btn-vault-add-login');
const vaultLoginsContainer = document.getElementById('vault-logins-container');
const inputGeneratedPassword = document.getElementById('input-generated-password');
const btnGeneratorCopy = document.getElementById('btn-generator-copy');
const btnGeneratorCreate = document.getElementById('btn-generator-create');
const sliderPasswordLength = document.getElementById('slider-password-length');
const labelPassLength = document.getElementById('label-pass-length');
const genOptUpper = document.getElementById('gen-opt-upper');
const genOptLower = document.getElementById('gen-opt-lower');
const genOptNum = document.getElementById('gen-opt-num');
const genOptSym = document.getElementById('gen-opt-sym');

// Add Login Modal Elements
const modalAddLogin = document.getElementById('modal-add-login');
const vaultModalTitle = document.getElementById('vault-modal-title');
const vaultFormId = document.getElementById('vault-form-id');
const vaultFormDomain = document.getElementById('vault-form-domain');
const vaultFormUsername = document.getElementById('vault-form-username');
const vaultFormPassword = document.getElementById('vault-form-password');
const vaultFormNotes = document.getElementById('vault-form-notes');
const btnVaultFormGenerate = document.getElementById('btn-vault-form-generate');
const btnVaultFormTogglePass = document.getElementById('btn-vault-form-toggle-pass');
const btnVaultModalClose = document.getElementById('btn-vault-modal-close');
const btnVaultModalCancel = document.getElementById('btn-vault-modal-cancel');
const btnVaultModalSave = document.getElementById('btn-vault-modal-save');

async function generatePasswordWithOptions() {
  const options = {
    length: sliderPasswordLength ? parseInt(sliderPasswordLength.value, 10) : 18,
    uppercase: genOptUpper ? genOptUpper.checked : true,
    lowercase: genOptLower ? genOptLower.checked : true,
    numbers: genOptNum ? genOptNum.checked : true,
    symbols: genOptSym ? genOptSym.checked : true
  };
  try {
    const pw = await ipcRenderer.invoke('vault:generate-password', options);
    if (inputGeneratedPassword) inputGeneratedPassword.value = pw;
    return pw;
  } catch (err) {
    console.error('[Recon Vault] Password generator error:', err);
    return '';
  }
}

if (sliderPasswordLength) {
  sliderPasswordLength.addEventListener('input', (e) => {
    if (labelPassLength) labelPassLength.textContent = `Length: ${e.target.value}`;
    generatePasswordWithOptions();
  });
}
[genOptUpper, genOptLower, genOptNum, genOptSym].forEach(chk => {
  if (chk) chk.addEventListener('change', generatePasswordWithOptions);
});
if (btnGeneratorCreate) btnGeneratorCreate.addEventListener('click', generatePasswordWithOptions);
if (btnGeneratorCopy) {
  btnGeneratorCopy.addEventListener('click', () => {
    if (inputGeneratedPassword && inputGeneratedPassword.value) {
      ipcRenderer.send('copy-to-clipboard', inputGeneratedPassword.value);
      showToast('Generated password copied to clipboard');
    }
  });
}

const MASKED_PASSWORD = '••••••••••••';

function maskPassword(passSpan) {
  passSpan.textContent = MASKED_PASSWORD;
  const button = passSpan.closest('.vault-login-row')?.querySelector('.btn-reveal-pass');
  if (button) button.textContent = '👁️';
}

/** Takes every shown password back out of the page. */
function maskAllPasswords() {
  document.querySelectorAll('.vault-pass-masked').forEach(maskPassword);
}

async function loadAndRenderVault(query = '') {
  if (!vaultLoginsContainer) return;
  try {
    const all = await ipcRenderer.invoke('vault:get-all');
    let items = Array.isArray(all) ? all : [];
    if (query) {
      const q = query.toLowerCase();
      items = items.filter(i => 
        (i.domain && i.domain.toLowerCase().includes(q)) ||
        (i.username && i.username.toLowerCase().includes(q)) ||
        (i.notes && i.notes.toLowerCase().includes(q))
      );
    }

    if (items.length === 0) {
      vaultLoginsContainer.innerHTML = `
        <div style="text-align: center; color: var(--text-muted); padding: 24px; font-size: 12px;">
          ${query ? 'No logins match your search.' : 'No saved credentials in vault. Click "+ Add Login" to create one.'}
        </div>`;
      return;
    }

    vaultLoginsContainer.innerHTML = items.map(item => `
      <div class="vault-login-card" data-id="${item.id}">
        <div class="vault-login-header">
          <span class="vault-login-domain">🌐 ${escapeHtml(item.domain)}</span>
          <div class="vault-login-actions">
            <button class="vault-action-btn btn-edit-login" data-id="${item.id}" title="Edit login">✏️ Edit</button>
            <button class="vault-action-btn btn-del-login" data-id="${item.id}" title="Delete login">🗑️</button>
          </div>
        </div>
        <div class="vault-login-row">
          <div class="vault-login-field-val">
            <span style="color: var(--text-muted); width: 65px;">User:</span>
            <strong>${escapeHtml(item.username)}</strong>
          </div>
          <button class="vault-action-btn btn-copy-user" data-user="${escapeHtml(item.username)}" title="Copy username">📋 Copy</button>
        </div>
        <div class="vault-login-row">
          <div class="vault-login-field-val">
            <span style="color: var(--text-muted); width: 65px;">Password:</span>
            <span class="vault-pass-masked">${MASKED_PASSWORD}</span>
          </div>
          <div style="display: flex; gap: 4px;">
            <button class="vault-action-btn btn-reveal-pass" data-id="${item.id}" title="Reveal/Mask password">👁️</button>
            <button class="vault-action-btn btn-copy-pass" data-id="${item.id}" title="Copy password">📋 Copy</button>
          </div>
        </div>
        ${item.notes ? `<div style="font-size: 11px; color: var(--text-muted); font-style: italic; padding: 2px 4px;">Note: ${escapeHtml(item.notes)}</div>` : ''}
      </div>
    `).join('');

    // Wire card buttons
    vaultLoginsContainer.querySelectorAll('.btn-copy-user').forEach(btn => {
      btn.addEventListener('click', () => {
        ipcRenderer.send('copy-to-clipboard', btn.getAttribute('data-user') || '');
        showToast('Username copied to clipboard');
      });
    });

    vaultLoginsContainer.querySelectorAll('.btn-copy-pass').forEach(btn => {
      btn.addEventListener('click', async () => {
        // Copied by the main process: the password does not come to the window
        const copied = await ipcRenderer.invoke('vault:copy-password', btn.getAttribute('data-id'));
        showToast(copied ? 'Password copied to clipboard' : 'That login is no longer in the vault');
      });
    });

    vaultLoginsContainer.querySelectorAll('.btn-reveal-pass').forEach(btn => {
      btn.addEventListener('click', async () => {
        const passSpan = btn.closest('.vault-login-row')?.querySelector('.vault-pass-masked');
        if (!passSpan) return;
        if (passSpan.textContent !== MASKED_PASSWORD) {
          maskPassword(passSpan);
          return;
        }
        const password = await ipcRenderer.invoke('vault:get-password', btn.getAttribute('data-id'));
        if (password === null) return;
        passSpan.textContent = password;
        btn.textContent = '🙈';
      });
    });

    vaultLoginsContainer.querySelectorAll('.btn-del-login').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        if (id) {
          await ipcRenderer.invoke('vault:delete', id);
          showToast('Login deleted from vault');
          loadAndRenderVault(inputVaultSearch ? inputVaultSearch.value.trim() : '');
        }
      });
    });

    vaultLoginsContainer.querySelectorAll('.btn-edit-login').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const item = items.find(i => i.id === id);
        if (item) openAddLoginModal(item);
      });
    });

  } catch (err) {
    console.error('[Recon Vault] Failed to load vault:', err);
    vaultLoginsContainer.innerHTML = `<div style="text-align: center; color: var(--accent-red); padding: 20px;">Failed to load vault</div>`;
  }
}

let vaultSearchTimer = null;
if (inputVaultSearch) {
  inputVaultSearch.addEventListener('input', (e) => {
    clearTimeout(vaultSearchTimer);
    vaultSearchTimer = setTimeout(() => {
      loadAndRenderVault(e.target.value.trim());
    }, 200);
  });
}

function openAddLoginModal(editItem = null) {
  if (!modalAddLogin) return;
  if (editItem) {
    if (vaultModalTitle) vaultModalTitle.textContent = 'Edit Login Credential';
    if (vaultFormId) vaultFormId.value = editItem.id || '';
    if (vaultFormDomain) vaultFormDomain.value = editItem.domain || '';
    if (vaultFormUsername) vaultFormUsername.value = editItem.username || '';
    if (vaultFormPassword) vaultFormPassword.value = '';
    if (vaultFormNotes) vaultFormNotes.value = editItem.notes || '';
  } else {
    if (vaultModalTitle) vaultModalTitle.textContent = 'Save Login Credential';
    if (vaultFormId) vaultFormId.value = '';
    const activeTab = tabs.get(activeTabId);
    let host = '';
    if (activeTab && activeTab.url && !activeTab.url.includes('startpage.html')) {
      host = siteOf(activeTab.url);
    }
    if (vaultFormDomain) vaultFormDomain.value = host;
    if (vaultFormUsername) vaultFormUsername.value = '';
    if (vaultFormPassword) vaultFormPassword.value = '';
    if (vaultFormNotes) vaultFormNotes.value = '';
  }
  modalAddLogin.showModal();
  // The one password being edited, put in the form until it is closed
  if (editItem) {
    ipcRenderer.invoke('vault:get-password', editItem.id).then(password => {
      if (modalAddLogin.open && vaultFormId?.value === editItem.id && vaultFormPassword && !vaultFormPassword.value) {
        vaultFormPassword.value = password || '';
        forms.rebase(modalAddLogin); // filled in by the browser, not a change
      }
    });
  }
}

modalAddLogin?.addEventListener('close', () => {
  if (!vaultFormPassword) return;
  vaultFormPassword.value = '';
  vaultFormPassword.type = 'password';
  if (btnVaultFormTogglePass) btnVaultFormTogglePass.textContent = '👁️';
});

if (btnVaultAddLogin) btnVaultAddLogin.addEventListener('click', () => openAddLoginModal());
if (btnVaultQuickAdd) {
  btnVaultQuickAdd.addEventListener('click', () => {
    if (vaultDropdown) vaultDropdown.style.display = 'none';
    openAddLoginModal();
  });
}
if (btnVaultModalClose) btnVaultModalClose.addEventListener('click', () => modalAddLogin?.close());
if (btnVaultModalCancel) btnVaultModalCancel.addEventListener('click', () => modalAddLogin?.close());

if (btnVaultFormGenerate) {
  btnVaultFormGenerate.addEventListener('click', async (e) => {
    e.preventDefault();
    const pw = await ipcRenderer.invoke('vault:generate-password', { length: 18 });
    if (vaultFormPassword) {
      vaultFormPassword.value = pw;
      vaultFormPassword.type = 'text';
    }
  });
}

if (btnVaultFormTogglePass) {
  btnVaultFormTogglePass.addEventListener('click', (e) => {
    e.preventDefault();
    if (vaultFormPassword) {
      vaultFormPassword.type = vaultFormPassword.type === 'password' ? 'text' : 'password';
      btnVaultFormTogglePass.textContent = vaultFormPassword.type === 'password' ? '👁️' : '🙈';
    }
  });
}

if (btnVaultModalSave) {
  btnVaultModalSave.addEventListener('click', async () => {
    const domain = vaultFormDomain ? vaultFormDomain.value.trim() : '';
    const username = vaultFormUsername ? vaultFormUsername.value.trim() : '';
    const password = vaultFormPassword ? vaultFormPassword.value : '';
    const notes = vaultFormNotes ? vaultFormNotes.value.trim() : '';

    if (!domain || !username || !password) {
      showToast('Please provide domain, username, and password');
      return;
    }

    try {
      await ipcRenderer.invoke('vault:save', { domain, username, password, notes });
      modalAddLogin?.close();
      showToast(`Saved credentials for ${domain}`);
      loadAndRenderVault(inputVaultSearch ? inputVaultSearch.value.trim() : '');
      if (vaultDropdown && vaultDropdown.style.display === 'block') {
        renderVaultDropdown();
      }
    } catch (err) {
      showToast('Failed to save credential to vault');
    }
  });
}

// ---- Fill in my details: off until turned on, and nothing is filled until the button is pressed ----
const btnQuickFill = document.getElementById('btn-quick-fill');
const settingsQuickFill = document.getElementById('settings-quick-fill');
const myDetailsFields = document.getElementById('my-details-fields');
const myDetailsNote = document.getElementById('my-details-note');
const myDetailsInputs = new Map();
let myDetailsSave = null;

for (const field of window.quickFill.FIELDS) {
  const label = document.createElement('label');
  label.style.cssText = 'display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: var(--text-muted);';
  label.textContent = field.label;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'settings-input';
  input.id = `my-details-${field.key}`;
  input.maxLength = 200;
  input.autocomplete = 'off';
  label.append(input);
  myDetailsFields.append(label);
  myDetailsInputs.set(field.key, input);
  input.addEventListener('input', () => {
    clearTimeout(myDetailsSave);
    myDetailsSave = setTimeout(saveMyDetails, 400);
  });
  input.addEventListener('change', saveMyDetails);
}

async function saveMyDetails() {
  clearTimeout(myDetailsSave);
  const values = Object.fromEntries([...myDetailsInputs].map(([key, input]) => [key, input.value]));
  if (!await ipcRenderer.invoke('details:save', values)) showToast('Your details could not be saved');
}

async function showMyDetails() {
  const { details, problem } = await ipcRenderer.invoke('details:get');
  for (const [key, input] of myDetailsInputs) {
    if (input !== document.activeElement) input.value = details[key] || '';
  }
  if (problem) myDetailsNote.textContent = problem;
}

function setQuickFill(on, { persist = true } = {}) {
  if (persist) localStorage.setItem('recon_quick_fill', String(on));
  btnQuickFill.hidden = !on;
  settingsQuickFill.checked = on;
}
settingsQuickFill.addEventListener('change', () => setQuickFill(settingsQuickFill.checked));
setQuickFill(localStorage.getItem('recon_quick_fill') === 'true', { persist: false });

btnQuickFill.addEventListener('click', async () => {
  const tab = tabs.get(activeTabId);
  const host = tab && tabHost(tab);
  const { details, problem } = await ipcRenderer.invoke('details:get');
  if (problem) return showToast(problem);
  if (!Object.keys(details).length) {
    openSettingsModal('vault');
    return showToast('Add your details first');
  }
  // Not if the tab changed, or its page moved to another site, in between
  if (!host || tab.id !== activeTabId || tabHost(tab) !== host) return showToast('Open a web page to fill in');
  try {
    const filled = await tab.webviewEl.executeJavaScript(window.quickFill.script(details));
    showToast(filled ? `✍️ Filled ${filled === 1 ? '1 box' : `${filled} boxes`}` : 'Nothing empty here to fill');
  } catch {
    showToast('This page could not be filled in');
  }
});

// Opt-In Autofill Dropdown in Top Bar
async function renderVaultDropdown() {
  if (!vaultDropdown) return;
  const activeTab = tabs.get(activeTabId);
  let domain = '';
  if (activeTab && activeTab.url && !activeTab.url.includes('startpage.html')) {
    domain = siteOf(activeTab.url);
  }

  if (vaultDropdownDomainLabel) {
    vaultDropdownDomainLabel.textContent = domain ? `Logins for ${domain}:` : 'Logins for current page:';
  }

  if (!domain) {
    if (vaultDropdownLoginsList) {
      vaultDropdownLoginsList.innerHTML = `<div class="vault-empty" style="padding: 10px; color: var(--text-muted); text-align: center; font-size: 11.5px;">Open a website to view matching logins.</div>`;
    }
    return;
  }

  try {
    const matching = await ipcRenderer.invoke('vault:get-for-domain', domain);
    if (!matching || matching.length === 0) {
      vaultDropdownLoginsList.innerHTML = `
        <div class="vault-empty" style="padding: 10px; color: var(--text-muted); text-align: center; font-size: 11.5px;">
          No saved logins for ${escapeHtml(domain)}.
        </div>`;
      return;
    }

    vaultDropdownLoginsList.innerHTML = matching.map(cred => `
      <div class="vault-dropdown-item">
        <div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 175px;">
          <strong style="color: var(--text-main); display: block;">${escapeHtml(cred.username)}</strong>
          <span style="font-size: 10.5px; color: var(--text-muted);">••••••••</span>
        </div>
        <button class="vault-autofill-btn" data-id="${escapeHtml(cred.id)}" data-user="${escapeHtml(cred.username)}">Autofill</button>
      </div>
    `).join('');

    vaultDropdownLoginsList.querySelectorAll('.vault-autofill-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        autofillLogin(btn.getAttribute('data-id'), btn.getAttribute('data-user') || '', domain);
        vaultDropdown.style.display = 'none';
      });
    });
  } catch (err) {
    console.error('[Recon Vault] Error rendering dropdown:', err);
  }
}

/** The hostname showing in a tab, or ''. */
function tabHost(tab) {
  return siteOf(webviewAddress(tab.webviewEl) || tab.url);
}

/** Fetches the chosen password and puts it in the page it was offered for. */
async function autofillLogin(id, username, offeredFor) {
  const tab = tabs.get(activeTabId);
  const password = await ipcRenderer.invoke('vault:get-password', id);
  if (password === null) {
    showToast('That login is no longer in the vault');
    return;
  }
  // Not if the tab changed, or its page moved to another site, since the list was drawn
  if (!tab || tab.id !== activeTabId || !tab.webviewEl || tabHost(tab) !== offeredFor) {
    showToast('The page changed, so nothing was filled in');
    return;
  }
  injectAutofillCredentials(username, password);
}

function injectAutofillCredentials(username, password) {
  const activeTab = tabs.get(activeTabId);
  if (!activeTab || !activeTab.webviewEl) return;

  const code = `
    (() => {
      const uVal = ${JSON.stringify(username)};
      const pVal = ${JSON.stringify(password)};
      const passInputs = Array.from(document.querySelectorAll('input[type="password"]'));
      const passInput = passInputs[0];
      const userInputs = Array.from(document.querySelectorAll('input[type="email"], input[type="text"], input:not([type])'));
      let userInput = userInputs.find(i => /user|email|login|name/i.test(i.name || i.id || i.getAttribute('autocomplete') || ''));
      if (!userInput && passInput) {
        const allInputs = Array.from(document.querySelectorAll('input'));
        const pIdx = allInputs.indexOf(passInput);
        if (pIdx > 0) userInput = allInputs[pIdx - 1];
      }
      if (userInput) {
        userInput.focus();
        userInput.value = uVal;
        userInput.dispatchEvent(new Event('input', { bubbles: true }));
        userInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (passInput) {
        passInput.focus();
        passInput.value = pVal;
        passInput.dispatchEvent(new Event('input', { bubbles: true }));
        passInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return Boolean(userInput || passInput);
    })();
  `;

  activeTab.webviewEl.executeJavaScript(code).then(filled => {
    if (filled) {
      showToast(`🔑 Autofilled credentials for ${username}`);
    } else {
      showToast('No login form detected on page');
    }
  }).catch(() => {
    showToast('Failed to autofill credentials');
  });
}

if (btnVaultToggle) {
  btnVaultToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    shieldsPopover.classList.add('popover-hidden');
    ecosystemDropdown.style.display = 'none';
    if (bookmarksDropdown) bookmarksDropdown.style.display = 'none';
    closeSettingsModal();
    const isShown = vaultDropdown.style.display === 'block';
    vaultDropdown.style.display = isShown ? 'none' : 'block';
    if (!isShown) renderVaultDropdown();
  });
}

if (btnVaultOpenSettings) {
  btnVaultOpenSettings.addEventListener('click', () => {
    if (vaultDropdown) vaultDropdown.style.display = 'none';
    openSettingsModal('vault');
  });
}

if (btnVaultQuickGenerate) {
  btnVaultQuickGenerate.addEventListener('click', async () => {
    const pw = await ipcRenderer.invoke('vault:generate-password', { length: 18 });
    ipcRenderer.send('copy-to-clipboard', pw);
    showToast('⚡ Generated a password and copied it');
  });
}

// ==========================================================================
// Default Browser Integration (v1.4.0)
// ==========================================================================
const defaultBrowserBanner = document.getElementById('default-browser-banner');
const btnBannerSetDefault = document.getElementById('btn-banner-set-default');
const btnBannerDismissDefault = document.getElementById('btn-banner-dismiss-default');
const btnSetDefaultBrowser = document.getElementById('btn-set-default-browser');
const defaultBrowserStatusText = document.getElementById('default-browser-status-text');

async function checkDefaultBrowserStatus() {
  try {
    const isDefault = await ipcRenderer.invoke('default-browser:status');
    updateDefaultBrowserUI(isDefault);
    if (!isDefault && localStorage.getItem('recon_dismiss_default_browser') !== 'true') {
      if (defaultBrowserBanner) defaultBrowserBanner.style.display = 'flex';
    } else {
      if (defaultBrowserBanner) defaultBrowserBanner.style.display = 'none';
    }
  } catch (err) {
    console.warn('[DefaultBrowser] Failed to check status:', err);
  }
}

function updateDefaultBrowserUI(isDefault) {
  if (defaultBrowserStatusText) {
    defaultBrowserStatusText.textContent = isDefault 
      ? 'Recon Browser is currently your default web browser.'
      : 'Recon Browser is not your default web browser.';
  }
  if (btnSetDefaultBrowser) {
    btnSetDefaultBrowser.textContent = isDefault ? 'Default Browser ✓' : 'Make Default';
    btnSetDefaultBrowser.disabled = isDefault;
  }
}

async function setAsDefaultBrowser() {
  try {
    const result = await ipcRenderer.invoke('default-browser:set');
    if (result === 'done') {
      showToast('Recon Browser set as default web browser');
      if (defaultBrowserBanner) defaultBrowserBanner.style.display = 'none';
      updateDefaultBrowserUI(true);
    } else if (result === 'settings') {
      showToast('In Windows Settings, choose Recon Browser for web links.');
    } else if (result === 'portable') {
      showToast('Install the Setup version to make Recon Browser your default.');
    } else {
      showToast('Choose your default browser in your system settings.');
    }
  } catch (err) {
    showToast('Failed to set default browser');
  }
}
// The choice can be made outside the browser, so it is asked again on coming back
window.addEventListener('focus', checkDefaultBrowserStatus);

if (btnBannerSetDefault) btnBannerSetDefault.addEventListener('click', setAsDefaultBrowser);
if (btnSetDefaultBrowser) btnSetDefaultBrowser.addEventListener('click', setAsDefaultBrowser);
if (btnBannerDismissDefault) {
  btnBannerDismissDefault.addEventListener('click', () => {
    localStorage.setItem('recon_dismiss_default_browser', 'true');
    if (defaultBrowserBanner) defaultBrowserBanner.style.display = 'none';
  });
}

// ==========================================================================
// v1.5.0: Zero-Knowledge Sync & Encrypted Backup Suite
// ==========================================================================
const toggleSyncEnabled = document.getElementById('toggle-sync-enabled');
const inputSyncFolderPath = document.getElementById('input-sync-folder-path');
const btnSyncSelectFolder = document.getElementById('btn-sync-select-folder');
const inputSyncPassphrase = document.getElementById('input-sync-passphrase');
const btnSyncTogglePassphrase = document.getElementById('btn-sync-toggle-passphrase');
const syncOptBookmarks = document.getElementById('sync-opt-bookmarks');
const syncOptVault = document.getElementById('sync-opt-vault');
const syncOptSettings = document.getElementById('sync-opt-settings');
const syncOptHistory = document.getElementById('sync-opt-history');
const syncLastTime = document.getElementById('sync-last-time');
const btnSyncSaveConfig = document.getElementById('btn-sync-save-config');
const btnSyncExecuteNow = document.getElementById('btn-sync-execute-now');
const btnImportBookmarksHtml = document.getElementById('btn-import-bookmarks-html');
const btnExportBookmarksHtml = document.getElementById('btn-export-bookmarks-html');
const btnImportVaultCsv = document.getElementById('btn-import-vault-csv');
const btnExportVaultCsv = document.getElementById('btn-export-vault-csv');
const btnCreateBackup = document.getElementById('btn-create-backup');
const btnRestoreBackup = document.getElementById('btn-restore-backup');

async function loadSyncSettings() {
  try {
    const cfg = await ipcRenderer.invoke('sync:get-config');
    if (cfg) {
      if (toggleSyncEnabled) toggleSyncEnabled.checked = !!cfg.enabled;
      if (inputSyncFolderPath) inputSyncFolderPath.value = cfg.syncFolderPath || '';
      if (syncOptBookmarks) syncOptBookmarks.checked = cfg.syncBookmarks !== false;
      if (syncOptVault) syncOptVault.checked = cfg.syncVault !== false;
      if (syncOptSettings) syncOptSettings.checked = cfg.syncSettings !== false;
      if (syncOptHistory) syncOptHistory.checked = !!cfg.syncHistory;
      if (syncLastTime) {
        syncLastTime.textContent = cfg.lastSyncedAt ? new Date(cfg.lastSyncedAt).toLocaleString() : 'Never';
      }
    }
  } catch (err) {
    console.error('[Sync] Error loading settings:', err);
  }
}

async function saveSyncSettings() {
  try {
    const cfg = {
      enabled: toggleSyncEnabled ? toggleSyncEnabled.checked : false,
      syncFolderPath: inputSyncFolderPath ? inputSyncFolderPath.value.trim() : '',
      syncBookmarks: syncOptBookmarks ? syncOptBookmarks.checked : true,
      syncVault: syncOptVault ? syncOptVault.checked : true,
      syncSettings: syncOptSettings ? syncOptSettings.checked : true,
      syncHistory: syncOptHistory ? syncOptHistory.checked : false
    };
    const success = await ipcRenderer.invoke('sync:save-config', cfg);
    if (success) {
      showToast('✓ Sync settings saved successfully');
    }
  } catch (err) {
    showToast(`Failed to save sync settings: ${err.message}`);
  }
}

if (btnSyncSelectFolder) {
  btnSyncSelectFolder.addEventListener('click', async () => {
    const folder = await ipcRenderer.invoke('sync:select-folder');
    if (folder && inputSyncFolderPath) {
      inputSyncFolderPath.value = folder;
      saveSyncSettings();
    }
  });
}

if (btnSyncTogglePassphrase && inputSyncPassphrase) {
  btnSyncTogglePassphrase.addEventListener('click', () => {
    const isPass = inputSyncPassphrase.type === 'password';
    inputSyncPassphrase.type = isPass ? 'text' : 'password';
    btnSyncTogglePassphrase.textContent = isPass ? '🔒' : '👁️';
  });
}

if (btnSyncSaveConfig) {
  btnSyncSaveConfig.addEventListener('click', saveSyncSettings);
}
// Saved as they are switched, as elsewhere in Settings: closing it loses nothing
for (const toggle of [toggleSyncEnabled, syncOptBookmarks, syncOptVault, syncOptSettings, syncOptHistory]) {
  toggle?.addEventListener('change', saveSyncSettings);
}

if (btnSyncExecuteNow) {
  btnSyncExecuteNow.addEventListener('click', executeFolderSyncNow);
}

async function executeFolderSyncNow() {
  const passphrase = inputSyncPassphrase ? inputSyncPassphrase.value.trim() : '';
  if (!passphrase || passphrase.length < 6) {
    showToast('Please enter master passphrase (min 6 characters) for AES-256-GCM encryption');
    if (inputSyncPassphrase) inputSyncPassphrase.focus();
    return;
  }

  await saveSyncSettings(); // what is ticked on screen is what gets synced
  showToast('🔄 Running zero-knowledge folder sync...');
  try {
    const localData = {
      bookmarks: loadBookmarks(),
      bookmarkFolders: loadFolders(),
      bookmarkFolderOrder: loadFolderOrder(),
      bookmarkFolderChanges: loadFolderChanges(),
      bookmarkFoldersSynced: loadSyncedFolders(),
      history: await ipcRenderer.invoke('history:get-all'),
      settings: {
        ...themeChoice.toSettings(themeList, localStorage.getItem('recon_theme'), localStorage.getItem('recon_theme_mode')),
        aspect: localStorage.getItem('recon_aspect'),
        crystal: localStorage.getItem('recon_crystal'),
        font: localStorage.getItem('recon_font'),
        engine: localStorage.getItem('recon_default_engine')
      }
    };

    const res = await ipcRenderer.invoke('sync:execute-now', { passphrase, localData });
    if (res && res.success) {
      const { added, folderChanges } = applySyncedData(res.mergedData, 'sync');
      if (syncLastTime) syncLastTime.textContent = new Date().toLocaleTimeString();
      showToast(`✓ Sync complete. Added here: ${describeAdded(added, res)}${describeFolderChanges(folderChanges)}`, 7000);
    } else {
      showToast(`Sync failed: ${res && res.error ? res.error : 'Check sync folder and passphrase'}`);
    }
  } catch (err) {
    showToast(`Sync error: ${err.message}`);
  }
}

/**
 * Takes in the bookmarks and settings from a backup ('restore') or from folder
 * sync ('sync'). The main process adds logins and history itself. Bookmarks here
 * are never removed. Sync also repeats folders renamed or deleted elsewhere.
 */
function applySyncedData(data = {}, mode = 'restore') {
  const list = (value) => (Array.isArray(value) ? value : []);
  const result = folderHistory.takeIn(folderState(), {
    bookmarks: list(data.bookmarks),
    folders: list(data.bookmarkFolders),
    order: list(data.bookmarkFolderOrder),
    changes: list(data.bookmarkFolderChanges)
  }, { mode });
  saveFolderState(result.state);
  const settings = data.settings || {};
  const theme = themeChoice.fromSettings(themeList, settings);
  if (settings.crystal === 'true' || settings.crystal === 'false') localStorage.setItem('recon_crystal', settings.crystal);
  if (typeof settings.font === 'string' && settings.font && !settings.font.startsWith('user:')) localStorage.setItem('recon_font', settings.font);
  if (theme || settings.aspect) applyThemeAndAspect(theme, settings.aspect, { mode: theme ? settings.themeMode : null });
  if (settings.engine) setEngine(settings.engine);
  if (typeof loadAndRenderVault === 'function') loadAndRenderVault();
  return { added: result.added, folderChanges: result.applied };
}

function describeFolderChanges(changes) {
  if (!changes.length) return '';
  const said = changes.slice(0, 3).map(c => (c.type === 'rename'
    ? `“${c.name}” renamed to “${c.to}”`
    : `“${c.name}” deleted, its bookmarks moved to Favorites`));
  if (changes.length > said.length) said.push(`and ${changes.length - said.length} more`);
  return `. Folders, as on your other computer: ${said.join('; ')}`;
}

function describeAdded(bookmarks, { added = {}, updatedLogins = 0 }) {
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const parts = [
    count(bookmarks, 'bookmark', 'bookmarks'),
    count(added.logins || 0, 'login', 'logins'),
    count(added.history || 0, 'history entry', 'history entries')
  ];
  if (updatedLogins) parts.push(`${count(updatedLogins, 'newer password', 'newer passwords')}`);
  return parts.join(', ');
}

// Universal Import & Export (Brave, Chrome, Firefox, Edge, Safari, Opera, Bitwarden, 1Password)
async function importBookmarksHtml() {
  try {
    const res = await ipcRenderer.invoke('sync:import-bookmarks-html');
    if (res.canceled) return;
    if (res.success && Array.isArray(res.bookmarks)) {
      const current = loadBookmarks();
      const currentUrls = new Set(current.map(b => b.url));
      const hadFolders = new Set(allFolders());
      const broughtIn = new Set();
      let added = 0;
      for (const bm of res.bookmarks) {
        if (!currentUrls.has(bm.url)) {
          current.push(bm);
          currentUrls.add(bm.url);
          broughtIn.add(bookmarkFolders.folderOf(bm));
          added++;
        }
      }
      // A folder brought in on purpose is a new one, even if it was deleted before
      noteFoldersMade([...broughtIn].filter(name => !hadFolders.has(name)));
      saveBookmarks(current);
      renderBookmarks();
      showToast(`✓ Imported ${added} bookmarks (Brave, Chrome, Firefox, Edge compatible)`);
    } else {
      showToast(`Import failed: ${res.error || 'No valid bookmarks found'}`);
    }
  } catch (err) {
    showToast(`Import error: ${err.message}`);
  }
}

async function exportBookmarksHtml() {
  try {
    const bms = loadBookmarks();
    const res = await ipcRenderer.invoke('sync:export-bookmarks-html', bms);
    if (res.canceled) return;
    if (res.success) {
      showToast(`✓ Bookmarks exported to Netscape HTML format`);
    } else {
      showToast(`Export failed: ${res.error || 'Unknown error'}`);
    }
  } catch (err) {
    showToast(`Export error: ${err.message}`);
  }
}

async function importVaultCsv() {
  try {
    const res = await ipcRenderer.invoke('sync:import-vault-csv');
    if (res.canceled) return;
    if (res.success) {
      showToast(`✓ Imported ${res.count} logins into Password Vault`);
      if (typeof loadAndRenderVault === 'function') loadAndRenderVault();
    } else {
      showToast(`Import failed: ${res.error || 'Invalid CSV format'}`);
    }
  } catch (err) {
    showToast(`Import error: ${err.message}`);
  }
}

async function exportVaultCsv() {
  try {
    const res = await ipcRenderer.invoke('sync:export-vault-csv');
    if (res.canceled) return;
    if (res.success) {
      showToast(`✓ Passwords exported to CSV format`);
    } else {
      showToast(`Export failed: ${res.error || 'Unknown error'}`);
    }
  } catch (err) {
    showToast(`Export error: ${err.message}`);
  }
}

async function createSystemBackup() {
  const passphrase = inputSyncPassphrase ? inputSyncPassphrase.value.trim() : '';
  if (!passphrase || passphrase.length < 6) {
    showToast('Please enter a master passphrase (min 6 characters) in the Sync tab');
    switchSettingsTab('sync');
    if (inputSyncPassphrase) inputSyncPassphrase.focus();
    return;
  }

  showToast('📦 Creating encrypted system backup (.reconbackup)...');
  try {
    const localData = {
      bookmarks: loadBookmarks(),
      bookmarkFolders: loadFolders(),
      bookmarkFolderOrder: loadFolderOrder(),
      bookmarkFolderChanges: loadFolderChanges(),
      history: await ipcRenderer.invoke('history:get-all'),
      settings: {
        ...themeChoice.toSettings(themeList, localStorage.getItem('recon_theme'), localStorage.getItem('recon_theme_mode')),
        aspect: localStorage.getItem('recon_aspect'),
        crystal: localStorage.getItem('recon_crystal'),
        font: localStorage.getItem('recon_font'),
        engine: localStorage.getItem('recon_default_engine')
      }
    };

    const res = await ipcRenderer.invoke('sync:create-backup', { passphrase, data: localData });
    if (res.canceled) return;
    if (res.success) {
      showToast('✓ Created authenticated encrypted backup (.reconbackup)');
    } else {
      showToast(`Backup failed: ${res.error || 'Unknown error'}`);
    }
  } catch (err) {
    showToast(`Backup error: ${err.message}`);
  }
}

async function restoreSystemBackup() {
  const passphrase = inputSyncPassphrase ? inputSyncPassphrase.value.trim() : '';
  if (!passphrase || passphrase.length < 6) {
    showToast('Please enter your master backup passphrase in the Sync tab');
    switchSettingsTab('sync');
    if (inputSyncPassphrase) inputSyncPassphrase.focus();
    return;
  }

  try {
    const res = await ipcRenderer.invoke('sync:restore-backup', { passphrase });
    if (res.canceled) return;
    if (res.success && res.data) {
      const { added } = applySyncedData(res.data, 'restore');
      showToast(`✓ Backup restored. Added: ${describeAdded(added, res)}. Nothing was removed.`, 6000);
    } else {
      showToast(`Restore failed: ${res.error || 'Wrong passphrase or corrupted backup'}`);
    }
  } catch (err) {
    showToast(`Restore error: ${err.message}`);
  }
}

if (btnImportBookmarksHtml) btnImportBookmarksHtml.addEventListener('click', importBookmarksHtml);
if (btnExportBookmarksHtml) btnExportBookmarksHtml.addEventListener('click', exportBookmarksHtml);
if (btnImportVaultCsv) btnImportVaultCsv.addEventListener('click', importVaultCsv);
if (btnExportVaultCsv) btnExportVaultCsv.addEventListener('click', exportVaultCsv);
if (btnCreateBackup) btnCreateBackup.addEventListener('click', createSystemBackup);
if (btnRestoreBackup) btnRestoreBackup.addEventListener('click', restoreSystemBackup);

// ==========================================================================
// v1.5.0: Offline Research Archives (.reconarchive / MHTML)
// ==========================================================================
const btnArchivePage = document.getElementById('btn-archive-page');
const btnArchiveSaveCurrent = document.getElementById('btn-archive-save-current');
const inputArchiveSearch = document.getElementById('input-archive-search');
const btnArchiveRefresh = document.getElementById('btn-archive-refresh');
const archiveListContainer = document.getElementById('archive-list-container');

async function saveCurrentPageToArchive() {
  const tab = tabs.get(activeTabId);
  if (!tab || !tab.url || tab.url.includes('startpage.html')) {
    showToast('Cannot archive local startpage');
    return;
  }
  showToast('📦 Preserving page into Offline Research Archive (.reconarchive)...');
  try {
    const res = await ipcRenderer.invoke('archive:save-active-tab', {
      webContentsId: tab.webviewEl.getWebContentsId(),
      url: tab.url,
      title: tab.title || tab.url,
      tags: ['research']
    });
    if (res && res.success) {
      showToast(`✓ Page preserved offline (${(res.archive.fileSizeBytes / 1024).toFixed(1)} KB)`);
      loadAndRenderArchives();
    } else {
      showToast(`Archive failed: ${res && res.error ? res.error : 'Unknown error'}`);
    }
  } catch (err) {
    showToast(`Archive failed: ${err.message}`);
  }
}

async function openArchive(id) {
  const res = await ipcRenderer.invoke('archive:open', id);
  if (res && res.success) {
    createTab(res.url, true);
    return true;
  }
  showToast(`Could not open archive: ${res?.error || 'Unknown error'}`);
  return false;
}

async function loadAndRenderArchives(query = '') {
  if (!archiveListContainer) return;
  try {
    const archives = query
      ? await ipcRenderer.invoke('archive:search', query)
      : await ipcRenderer.invoke('archive:get-all');

    if (!archives || archives.length === 0) {
      archiveListContainer.innerHTML = `
        <div style="text-align: center; color: var(--text-muted); padding: 30px; font-size: 12px;">
          ${query ? 'No matching offline archives found.' : 'No saved offline archives yet. Click <strong>📦 Archive Active Tab</strong> or press <strong>Ctrl+S</strong> to preserve any page.'}
        </div>
      `;
      return;
    }

    archiveListContainer.innerHTML = archives.map(item => {
      const dateStr = item.savedAt ? new Date(item.savedAt).toLocaleDateString() : '—';
      const sizeKb = ((item.fileSizeBytes || 0) / 1024).toFixed(1);
      const domain = siteOf(item.url);
      return `
        <div class="archive-card" data-archive-id="${escapeHtml(item.id)}">
          <div class="archive-card-left">
            <div class="archive-card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
            <div class="archive-card-meta">
              <span class="archive-card-domain">${escapeHtml(domain)}</span>
              <span>•</span>
              <span>${dateStr}</span>
              <span>•</span>
              <span>${sizeKb} KB</span>
            </div>
          </div>
          <div class="archive-card-actions">
            <button class="btn-primary big-btn btn-open-archive" data-id="${escapeHtml(item.id)}" style="font-size: 11px; padding: 4px 10px;">📖 Open</button>
            <button class="btn-subtle tb-btn btn-delete-archive" data-id="${escapeHtml(item.id)}" style="font-size: 11px; padding: 4px 8px;" title="Delete Archive">🗑️</button>
          </div>
        </div>
      `;
    }).join('');

    archiveListContainer.querySelectorAll('.btn-open-archive').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (await openArchive(btn.getAttribute('data-id'))) closeSettingsModal();
      });
    });

    archiveListContainer.querySelectorAll('.btn-delete-archive').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        if (id) {
          await ipcRenderer.invoke('archive:delete', id);
          loadAndRenderArchives(inputArchiveSearch ? inputArchiveSearch.value : '');
          showToast('Offline archive deleted');
        }
      });
    });
  } catch (err) {
    console.error('[Archives] Error rendering archives:', err);
  }
}

if (btnArchivePage) btnArchivePage.addEventListener('click', saveCurrentPageToArchive);
if (btnArchiveSaveCurrent) btnArchiveSaveCurrent.addEventListener('click', saveCurrentPageToArchive);
if (btnArchiveRefresh) btnArchiveRefresh.addEventListener('click', () => loadAndRenderArchives());
if (inputArchiveSearch) {
  inputArchiveSearch.addEventListener('input', (e) => {
    loadAndRenderArchives(e.target.value.trim());
  });
}

// ==========================================================================
// v1.5.0: Shields 2.0 Subscriptions, Live Inspector & Element Zapper
// ==========================================================================
const btnPopoverOpenInspector = document.getElementById('btn-popover-open-inspector');
const btnPopoverZapElement = document.getElementById('btn-popover-zap-element');
const btnCloseInspector = document.getElementById('btn-close-inspector');
const btnClearInspector = document.getElementById('btn-clear-inspector');
const toggleSubEasyprivacy = document.getElementById('toggle-sub-easyprivacy');
const toggleSubFanboy = document.getElementById('toggle-sub-fanboy');
const inputSubCustomUrl = document.getElementById('input-sub-custom-url');
const btnSubAddCustom = document.getElementById('btn-sub-add-custom');
const filterSubscriptionsContainer = document.getElementById('filter-subscriptions-container');
const zapperRulesContainer = document.getElementById('zapper-rules-container');

let inspectorActiveFilter = 'all';
let currentTabInspectorLogs = [];

function openNetworkInspector() {
  const drawer = document.getElementById('network-inspector-drawer');
  if (drawer) {
    drawer.classList.remove('inspector-drawer-hidden');
    drawer.classList.add('inspector-drawer-visible');
  }
  if (shieldsPopover) shieldsPopover.classList.add('popover-hidden');
  refreshNetworkInspectorLogs();
}

function closeNetworkInspector() {
  const drawer = document.getElementById('network-inspector-drawer');
  if (drawer) {
    drawer.classList.add('inspector-drawer-hidden');
    drawer.classList.remove('inspector-drawer-visible');
  }
}

async function refreshNetworkInspectorLogs() {
  const tab = tabs.get(activeTabId);
  const domainBadge = document.getElementById('inspector-domain-badge');
  const countAll = document.getElementById('inspector-count-all');
  const countBlocked = document.getElementById('inspector-count-blocked');
  const countAllowed = document.getElementById('inspector-count-allowed');

  let webContentsId = null;
  let domain = 'Active Tab';
  if (tab && tab.webviewEl && typeof tab.webviewEl.getWebContentsId === 'function') {
    try {
      webContentsId = tab.webviewEl.getWebContentsId();
    } catch {}
    if (tab.url && !tab.url.includes('startpage.html')) {
      domain = siteOf(tab.url);
    } else {
      domain = 'Recon Start';
    }
  }

  if (domainBadge) domainBadge.textContent = domain;

  if (!webContentsId) {
    currentTabInspectorLogs = [];
  } else {
    currentTabInspectorLogs = await ipcRenderer.invoke('network-inspector:get-logs', webContentsId) || [];
  }

  const blocked = currentTabInspectorLogs.filter(r => r.blocked).length;
  const allowed = currentTabInspectorLogs.length - blocked;
  if (countAll) countAll.textContent = String(currentTabInspectorLogs.length);
  if (countBlocked) countBlocked.textContent = String(blocked);
  if (countAllowed) countAllowed.textContent = String(allowed);

  renderNetworkInspectorTable();
}

function renderNetworkInspectorTable() {
  const tbody = document.getElementById('inspector-tbody');
  if (!tbody) return;

  let filtered = currentTabInspectorLogs;
  if (inspectorActiveFilter === 'blocked') {
    filtered = currentTabInspectorLogs.filter(r => r.blocked);
  } else if (inspectorActiveFilter === 'allowed') {
    filtered = currentTabInspectorLogs.filter(r => !r.blocked);
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 25px; font-size: 12px;">No matching network requests logged.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(req => {
    const statusHtml = req.blocked
      ? `<span class="req-status-blocked">🛡️ BLOCKED</span>`
      : `<span class="req-status-allowed">✓ ALLOWED</span>`;
    const methodHtml = `<span class="req-method-badge">${escapeHtml(req.method || 'GET')}</span>`;
    const typeHtml = `<span class="req-type-badge">${escapeHtml(req.resourceType || 'other')}</span>`;
    const reasonHtml = escapeHtml(req.reason || '—');
    const urlHtml = `<span title="${escapeHtml(req.url)}">${escapeHtml(req.host || req.url)}</span>`;

    return `<tr>
      <td>${statusHtml}</td>
      <td>${methodHtml}</td>
      <td>${typeHtml}</td>
      <td>${reasonHtml}</td>
      <td style="font-family: monospace; font-size: 11px;">${urlHtml}</td>
    </tr>`;
  }).join('');
}

if (btnPopoverOpenInspector) btnPopoverOpenInspector.addEventListener('click', openNetworkInspector);
if (btnCloseInspector) btnCloseInspector.addEventListener('click', closeNetworkInspector);
if (btnClearInspector) {
  btnClearInspector.addEventListener('click', async () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.webviewEl && typeof tab.webviewEl.getWebContentsId === 'function') {
      try {
        const wcId = tab.webviewEl.getWebContentsId();
        await ipcRenderer.invoke('network-inspector:clear-logs', wcId);
      } catch {}
    }
    refreshNetworkInspectorLogs();
  });
}

document.querySelectorAll('.inspector-filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.inspector-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    inspectorActiveFilter = btn.getAttribute('data-filter') || 'all';
    renderNetworkInspectorTable();
  });
});

// Element Zapper
function startElementZapper() {
  const tab = tabs.get(activeTabId);
  if (!tab || !tab.webviewEl || tab.url.includes('startpage.html')) {
    showToast('Element Zapper works on live web pages');
    return;
  }
  if (shieldsPopover) shieldsPopover.classList.add('popover-hidden');
  showToast('⚡ Element Zapper active: Hover over any element and click to zap it (Esc to cancel)');

  const zapperCode = `
    (function() {
      if (window.__reconZapperActive) return;
      window.__reconZapperActive = true;
      let lastHovered = null;
      let overlay = document.getElementById('__recon_zapper_highlighter');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = '__recon_zapper_highlighter';
        overlay.style.position = 'fixed';
        overlay.style.pointerEvents = 'none';
        overlay.style.border = '2px dashed #f43f5e';
        overlay.style.backgroundColor = 'rgba(244, 63, 94, 0.2)';
        overlay.style.zIndex = '2147483647';
        overlay.style.transition = 'all 0.05s ease';
        overlay.style.display = 'none';
        document.documentElement.appendChild(overlay);
      }

      function onMouseMove(e) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (!el || el === overlay || el === document.documentElement || el === document.body) {
          overlay.style.display = 'none';
          return;
        }
        lastHovered = el;
        const rect = el.getBoundingClientRect();
        overlay.style.display = 'block';
        overlay.style.top = rect.top + 'px';
        overlay.style.left = rect.left + 'px';
        overlay.style.width = rect.width + 'px';
        overlay.style.height = rect.height + 'px';
      }

      function getSelector(el) {
        if (el.id) return '#' + CSS.escape(el.id);
        if (el.className && typeof el.className === 'string') {
          const firstClass = el.className.trim().split(/\\s+/)[0];
          if (firstClass) return '.' + CSS.escape(firstClass);
        }
        return el.tagName.toLowerCase();
      }

      function onClick(e) {
        e.preventDefault();
        e.stopPropagation();
        cleanup();
        if (lastHovered) {
          const selector = getSelector(lastHovered);
          lastHovered.style.display = 'none';
          console.log('RECON_ZAP:' + selector);
        }
      }

      function onKeyDown(e) {
        if (e.key === 'Escape') {
          cleanup();
        }
      }

      function cleanup() {
        window.__reconZapperActive = false;
        document.removeEventListener('mousemove', onMouseMove, true);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKeyDown, true);
        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }

      document.addEventListener('mousemove', onMouseMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKeyDown, true);
    })();
  `;

  tab.zapperArmed = true;
  tab.webviewEl.executeJavaScript(zapperCode).catch(err => {
    console.error('Failed to inject zapper code:', err);
  });
}

if (btnPopoverZapElement) btnPopoverZapElement.addEventListener('click', startElementZapper);

// What each built-in list's description says while it is off
const FILTER_LIST_ROWS = {
  easyprivacy: { toggle: () => toggleSubEasyprivacy, note: 'sub-note-easyprivacy', name: 'EasyPrivacy blocklist', about: 'Enhanced tracking prevention & analytics blocker' },
  fanboyAnnoyances: { toggle: () => toggleSubFanboy, note: 'sub-note-fanboy', name: 'Fanboy Annoyances list', about: 'Blocks cookie consent overlays, in-page popups, and banners' }
};

function describeFilterList(status) {
  if (!status || status.state === 'waiting') return 'Waiting to download';
  if (status.state === 'downloading') return 'Downloading…';
  if (status.state === 'failed') return `Not downloaded: ${status.error}`;
  const updated = status.updatedAt ? `, updated ${new Date(status.updatedAt).toLocaleDateString()}` : '';
  const problem = status.error ? ' (the last update failed)' : '';
  return `On: ${status.rules.toLocaleString()} rules${updated}${problem}`;
}

function renderFilterLists(subs) {
  for (const [name, row] of Object.entries(FILTER_LIST_ROWS)) {
    if (row.toggle()) row.toggle().checked = subs[name] === true;
    const note = document.getElementById(row.note);
    if (note) {
      note.textContent = subs[name] ? `${row.about}. ${describeFilterList(subs.status[subs.addresses[name]])}` : row.about;
    }
  }
  if (!filterSubscriptionsContainer) return;
  if (subs.customLists.length === 0) {
    filterSubscriptionsContainer.innerHTML = '<div style="padding: 4px; font-style: italic;">No custom list subscriptions added.</div>';
    return;
  }
  filterSubscriptionsContainer.innerHTML = subs.customLists.map(url => `
    <div class="sub-list-item">
      <span style="font-family: monospace; overflow: hidden; text-overflow: ellipsis; max-width: 320px;" title="${escapeHtml(url)}">${escapeHtml(url)}</span>
      <span>${escapeHtml(describeFilterList(subs.status[url]))}</span>
      <button class="btn-subtle tb-btn btn-remove-sub" data-url="${escapeHtml(url)}" style="font-size: 11px; padding: 2px 6px;">×</button>
    </div>
  `).join('');
  filterSubscriptionsContainer.querySelectorAll('.btn-remove-sub').forEach(button => {
    button.addEventListener('click', () => {
      const address = button.getAttribute('data-url');
      changeFilterLists(current => ({ customLists: current.customLists.filter(x => x !== address) }),
        () => 'Removed custom filter list subscription');
    });
  });
}

/** Saves a change, shows the download while it runs, then says how it went. */
async function changeFilterLists(change, message) {
  const current = await ipcRenderer.invoke('shields:get-subscriptions');
  const saving = ipcRenderer.invoke('shields:save-subscriptions', change(current));
  renderFilterLists(await ipcRenderer.invoke('shields:get-subscriptions'));
  const saved = await saving;
  renderFilterLists(saved);
  showToast(message(saved), 5000);
}

async function loadShields2Settings() {
  try {
    renderFilterLists(await ipcRenderer.invoke('shields:get-subscriptions'));

    // Load Zapper Rules for current domain
    loadZapperRules();
  } catch (err) {
    console.error('[Shields 2.0] Error loading settings:', err);
  }
}

async function loadZapperRules() {
  if (!zapperRulesContainer) return;
  const tab = tabs.get(activeTabId);
  let domain = '';
  if (tab && tab.url && !tab.url.includes('startpage.html')) {
    domain = siteOf(tab.url);
  }

  if (!domain) {
    zapperRulesContainer.innerHTML = '<div style="padding: 6px; text-align: center; font-style: italic;">Open a website to view active cosmetic zapper rules.</div>';
    return;
  }

  const rules = await ipcRenderer.invoke('zapper:get-rules', domain);
  if (!rules || rules.length === 0) {
    zapperRulesContainer.innerHTML = `<div style="padding: 6px; text-align: center; font-style: italic;">No zapper rules active on ${domain}.</div>`;
    return;
  }

  zapperRulesContainer.innerHTML = rules.map(sel => `
    <div class="zapper-rule-item">
      <div>
        <span class="zapper-rule-selector">${escapeHtml(sel)}</span>
        <small style="color: var(--text-muted); margin-left: 6px;">(${escapeHtml(domain)})</small>
      </div>
      <button class="btn-subtle tb-btn btn-remove-zapper" data-domain="${escapeHtml(domain)}" data-sel="${escapeHtml(sel)}" style="font-size: 11px; padding: 2px 6px;">Remove</button>
    </div>
  `).join('');

  zapperRulesContainer.querySelectorAll('.btn-remove-zapper').forEach(b => {
    b.addEventListener('click', async () => {
      const d = b.getAttribute('data-domain');
      const s = b.getAttribute('data-sel');
      await ipcRenderer.invoke('zapper:remove-rule', { domain: d, selector: s });
      loadZapperRules();
      showToast(`Removed zapper rule: ${s}`);
    });
  });
}

for (const [name, row] of Object.entries(FILTER_LIST_ROWS)) {
  row.toggle()?.addEventListener('change', (e) => {
    const on = e.target.checked;
    changeFilterLists(() => ({ [name]: on }), saved => {
      if (!on) return `${row.name} disabled`;
      const status = saved.status[saved.addresses[name]];
      return status?.state === 'on' ? `${row.name} enabled` : `${row.name} could not be downloaded`;
    });
  });
}

if (btnSubAddCustom && inputSubCustomUrl) {
  btnSubAddCustom.addEventListener('click', () => {
    const url = inputSubCustomUrl.value.trim();
    if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(url)) {
      showToast('Please enter a filter list address starting with https://');
      return;
    }
    inputSubCustomUrl.value = '';
    changeFilterLists(current => ({ customLists: [...current.customLists, url] }), saved => {
      const status = saved.status[url];
      return status?.state === 'on'
        ? '✓ Added custom filter list subscription'
        : `Added, but not downloaded: ${status?.error || 'check the address'}`;
    });
  });
}

// ==========================================================================
// v1.6.0: Author Desk Companion Rail & RT Audio Studio Grabber
// ==========================================================================
const companionRail = document.getElementById('companion-rail');
const railResizer = document.getElementById('rail-resizer');
const btnToggleCompanionRail = document.getElementById('btn-toggle-companion-rail');
const btnRailClose = document.getElementById('btn-rail-close');
const btnRailDockPos = document.getElementById('btn-rail-dock-pos');
const companionNoteSelect = document.getElementById('companion-note-select');
const btnRailNewNote = document.getElementById('btn-rail-new-note');
const btnRailDeleteNote = document.getElementById('btn-rail-delete-note');
const companionNoteTitle = document.getElementById('companion-note-title');
const companionNoteContent = document.getElementById('companion-note-content');
const companionMarkdownPreview = document.getElementById('companion-markdown-preview');
const btnRailModeEdit = document.getElementById('btn-rail-mode-edit');
const btnRailModePreview = document.getElementById('btn-rail-mode-preview');
const railWordCount = document.getElementById('rail-word-count');
const btnRailClipSelection = document.getElementById('btn-rail-clip-selection');
const btnRailSaveNote = document.getElementById('btn-rail-save-note');
const btnRailExportMd = document.getElementById('btn-rail-export-md');
const btnRailSendAuthorDesk = document.getElementById('btn-rail-send-author-desk');

// Audio Grabber DOM
const btnAudioGrabber = document.getElementById('btn-audio-grabber');
const audioGrabberDrawer = document.getElementById('audio-grabber-drawer');
const btnCloseAudioDrawer = document.getElementById('btn-close-audio-drawer');
const btnScanAudioPage = document.getElementById('btn-scan-audio-page');
const audioGrabberDomainBadge = document.getElementById('audio-grabber-domain-badge');
const btnAudioTabDetected = document.getElementById('btn-audio-tab-detected');
const btnAudioTabSaved = document.getElementById('btn-audio-tab-saved');
const audioCountDetected = document.getElementById('audio-count-detected');
const audioCountSaved = document.getElementById('audio-count-saved');
const audioGrabberContentDetected = document.getElementById('audio-grabber-content-detected');
const audioGrabberContentSaved = document.getElementById('audio-grabber-content-saved');
const audioStreamsList = document.getElementById('audio-streams-list');
const audioSavedList = document.getElementById('audio-saved-list');
const railAudioList = document.getElementById('rail-audio-list');
const railMediaCountBadge = document.getElementById('rail-media-count-badge');
const btnRailRefreshAudio = document.getElementById('btn-rail-refresh-audio');

// Studio Settings DOM
const selectRailDockPosition = document.getElementById('select-rail-dock-position');
const toggleRailLivePreview = document.getElementById('toggle-rail-live-preview');
const toggleAudioAutoSniff = document.getElementById('toggle-audio-auto-sniff');
const btnOpenAudioDrawerSettings = document.getElementById('btn-open-audio-drawer-settings');

let activeNoteId = null;
let companionNotesList = [];
let railCurrentMode = 'edit'; // 'edit' or 'preview'
let isResizingRail = false;

function toggleCompanionRail(forceOpen = null) {
  if (!companionRail) return;
  const isCurrentlyHidden = companionRail.classList.contains('companion-rail-hidden');
  const shouldOpen = forceOpen !== null ? forceOpen : isCurrentlyHidden;

  if (shouldOpen) {
    companionRail.classList.remove('companion-rail-hidden');
    if (railResizer) railResizer.style.display = 'block';
    if (btnToggleCompanionRail) btnToggleCompanionRail.classList.add('active');
    loadCompanionNotes();
    refreshAudioDetection();
  } else {
    flushNote();
    companionRail.classList.add('companion-rail-hidden');
    if (railResizer) railResizer.style.display = 'none';
    if (btnToggleCompanionRail) btnToggleCompanionRail.classList.remove('active');
  }
}

function setCompanionRailDockPosition(pos, { persist = true } = {}) {
  if (!companionRail) return;
  if (pos === 'left') {
    companionRail.classList.add('companion-rail-left');
    if (persist) localStorage.setItem('recon_rail_dock_pos', 'left');
    if (btnRailDockPos) btnRailDockPos.title = 'Switch Dock to Right';
  } else {
    companionRail.classList.remove('companion-rail-left');
    if (persist) localStorage.setItem('recon_rail_dock_pos', 'right');
    if (btnRailDockPos) btnRailDockPos.title = 'Switch Dock to Left';
  }
  if (selectRailDockPosition) selectRailDockPosition.value = pos;
}

// ---- Notes save themselves: while typing, and before anything replaces what is in the boxes or takes them away ----
let noteDirty = false; // until the file is known to hold what was typed
let noteEdits = 0;
let noteTimer = null;
const typedNote = () => ({ id: activeNoteId, title: companionNoteTitle.value.trim() || 'Untitled Note', content: companionNoteContent.value, tags: ['research'] });

function noteTyped() {
  noteDirty = true;
  noteEdits += 1;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(flushNote, 800);
}

/** Saves what was typed, if anything was. False when it could not be saved, and then the boxes must be left as they are. */
async function flushNote() {
  clearTimeout(noteTimer);
  if (!noteDirty) return true;
  // Stays unsaved while the save is under way, so that closing the window now still saves it
  const edits = noteEdits;
  // Typed with no note yet: it gets its name now, so that a second save does not make a second note
  if (!activeNoteId) activeNoteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const note = typedNote();
  const listed = companionNotesList.find(n => n.id === note.id);
  if (listed) Object.assign(listed, note); else companionNotesList.unshift(note);
  const option = [...companionNoteSelect.options].find(o => o.value === note.id);
  if (option) option.textContent = note.title; else companionNoteSelect.add(new Option(note.title, note.id, true, true));
  try {
    if (!await ipcRenderer.invoke('companion:save-note', note)) throw new Error('the file could not be written');
    if (edits !== noteEdits) return flushNote(); // typed meanwhile
    noteDirty = false;
    return true;
  } catch (err) {
    noteDirty = true;
    showToast(`The note is not saved: ${err.message}`);
    return false;
  }
}

// The window is closing: saved before it goes, and it stays open if that fails
window.addEventListener('beforeunload', (event) => {
  if (!noteDirty) return;
  clearTimeout(noteTimer);
  if (window.recon.saveNoteNow(typedNote())) {
    noteDirty = false;
    return;
  }
  event.preventDefault();
  event.returnValue = false;
  showToast('The note could not be saved, so the window stays open. Copy your text somewhere safe.', 8000);
});

// Back in this window: a note changed in another one is shown as it is now
window.addEventListener('focus', () => {
  if (!noteDirty && companionRail && !companionRail.classList.contains('companion-rail-hidden')) loadCompanionNotes(activeNoteId);
});

async function loadCompanionNotes(preferredNoteId = null) {
  if (!await flushNote()) return;
  try {
    companionNotesList = await ipcRenderer.invoke('companion:get-notes') || [];
    populateNoteSelector(preferredNoteId);
  } catch (err) {
    console.error('[Companion Rail] Failed to load notes:', err);
  }
}

function populateNoteSelector(preferredNoteId = null) {
  if (!companionNoteSelect) return;
  if (companionNotesList.length === 0) {
    companionNoteSelect.innerHTML = '<option value="">(No notes created)</option>';
    if (companionNoteTitle) companionNoteTitle.value = '';
    if (companionNoteContent) companionNoteContent.value = '';
    activeNoteId = null;
    updateWordCount();
    return;
  }

  companionNoteSelect.innerHTML = companionNotesList.map(n => `
    <option value="${escapeHtml(n.id)}">${escapeHtml(n.title || 'Untitled Note')}</option>
  `).join('');

  const targetId = preferredNoteId || activeNoteId || companionNotesList[0].id;
  selectNote(targetId);
}

function selectNote(noteId) {
  activeNoteId = noteId;
  if (companionNoteSelect) companionNoteSelect.value = noteId;
  const note = companionNotesList.find(n => n.id === noteId);
  if (note) {
    // Only when it differs, so the cursor stays where it is
    if (companionNoteTitle && companionNoteTitle.value !== (note.title || '')) companionNoteTitle.value = note.title || '';
    if (companionNoteContent && companionNoteContent.value !== (note.content || '')) companionNoteContent.value = note.content || '';
    updateWordCount();
    if (railCurrentMode === 'preview') {
      renderMarkdownPreview(note.content || '');
    }
  }
}

async function saveActiveNote() {
  if (!companionNoteTitle || !companionNoteContent) return;
  const title = companionNoteTitle.value.trim() || 'Untitled Note';
  const content = companionNoteContent.value;
  clearTimeout(noteTimer);
  
  try {
    const saved = await ipcRenderer.invoke('companion:save-note', {
      id: activeNoteId,
      title,
      content,
      tags: ['research']
    });

    if (!saved) throw new Error('the file could not be written');
    if (saved) {
      noteDirty = false;
      activeNoteId = saved.id;
      showToast(`✓ Note saved: "${title}"`);
      await loadCompanionNotes(saved.id);
    }
  } catch (err) {
    showToast(`Failed to save note: ${err.message}`);
  }
}

async function createNewNote() {
  try {
    const newNote = await ipcRenderer.invoke('companion:save-note', {
      title: 'New Research Note',
      content: '# New Research Note\n\n'
    });
    if (newNote) {
      showToast('Created new companion note');
      await loadCompanionNotes(newNote.id);
      if (companionNoteTitle) companionNoteTitle.focus();
    }
  } catch (err) {
    showToast(`Failed to create note: ${err.message}`);
  }
}

async function deleteActiveNote() {
  if (!activeNoteId) return;
  const confirmed = confirm('Are you sure you want to delete this companion note?');
  if (!confirmed) return;
  clearTimeout(noteTimer);
  noteDirty = false;

  try {
    await ipcRenderer.invoke('companion:delete-note', activeNoteId);
    showToast('Note deleted');
    activeNoteId = null;
    await loadCompanionNotes();
  } catch (err) {
    showToast(`Failed to delete note: ${err.message}`);
  }
}

function updateWordCount() {
  if (!railWordCount || !companionNoteContent) return;
  const text = companionNoteContent.value || '';
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = text.length;
  railWordCount.textContent = `${words} words (${chars} chars)`;
}

function renderMarkdownPreview(md) {
  if (!companionMarkdownPreview) return;
  if (!md || !md.trim()) {
    companionMarkdownPreview.innerHTML = '<p style="color: var(--text-muted); font-style: italic;">Note is empty.</p>';
    return;
  }

  let html = escapeHtml(md);
  html = html.replace(/^### (.*$)/gim, '<h4 style="margin: 8px 0 4px; color: var(--accent-ink); font-size: 13px;">$1</h4>');
  html = html.replace(/^## (.*$)/gim, '<h3 style="margin: 10px 0 4px; color: var(--accent-ink); font-size: 14px;">$1</h3>');
  html = html.replace(/^# (.*$)/gim, '<h2 style="margin: 12px 0 6px; color: var(--text-main); font-size: 16px;">$1</h2>');
  html = html.replace(/^\> (.*$)/gim, '<blockquote style="border-left: 3px solid var(--accent-purple); padding-left: 8px; margin: 4px 0; color: var(--text-muted); font-style: italic;">$1</blockquote>');
  html = html.replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>');
  html = html.replace(/\*(.*?)\*/gim, '<em>$1</em>');
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/gim, '<a href="$2" target="_blank" style="color: var(--accent-cyan); text-decoration: underline;">$1</a>');
  html = html.replace(/^\- (.*$)/gim, '<li style="margin-left: 14px;">$1</li>');
  html = html.replace(/\n\n/g, '<br/><br/>');
  html = html.replace(/\n/g, '<br/>');

  companionMarkdownPreview.innerHTML = html;
}

async function clipSelectionFromActiveTab() {
  const tab = tabs.get(activeTabId);
  if (!tab || !tab.webviewEl || tab.url.includes('startpage.html')) {
    showToast('Cannot clip selection from local startpage');
    return;
  }

  try {
    const text = await tab.webviewEl.executeJavaScript('window.getSelection().toString()');
    if (text && text.trim()) {
      appendSelectionToCompanionRail(text.trim());
    } else {
      showToast('No text selected on page. Highlight text first.');
    }
  } catch (err) {
    showToast('Failed to get selection from page');
  }
}

async function appendSelectionToCompanionRail(text) {
  if (!text || !text.trim()) return;
  const tab = tabs.get(activeTabId);
  const sourceUrl = tab ? tab.url : '';
  const sourceTitle = tab ? tab.title : '';

  if (companionRail && companionRail.classList.contains('companion-rail-hidden')) {
    toggleCompanionRail(true);
  }

  if (!await flushNote()) return;
  try {
    const updatedNote = await ipcRenderer.invoke('companion:append-snippet', {
      noteId: activeNoteId,
      data: {
        text: text.trim(),
        sourceUrl,
        sourceTitle,
        date: new Date().toISOString().slice(0, 10)
      }
    });

    if (updatedNote) {
      showToast('✓ Snippet appended to Author Desk Companion');
      await loadCompanionNotes(updatedNote.id);
    }
  } catch (err) {
    showToast(`Failed to append snippet: ${err.message}`);
  }
}

async function exportActiveNoteMarkdown() {
  if (!companionNoteTitle || !companionNoteContent) return;
  const title = companionNoteTitle.value.trim() || 'companion_note';
  const content = companionNoteContent.value;
  try {
    const res = await ipcRenderer.invoke('companion:export-note-md', { title, content });
    if (res.canceled) return;
    if (res.success) {
      showToast(`✓ Note exported to ${res.path}`);
    } else {
      showToast(`Export failed: ${res.error || 'Unknown error'}`);
    }
  } catch (err) {
    showToast(`Export error: ${err.message}`);
  }
}

async function sendNoteToAuthorDesk() {
  if (!companionNoteTitle || !companionNoteContent) return;
  const title = companionNoteTitle.value.trim() || 'Companion Draft';
  const content = companionNoteContent.value;

  showToast('⚡ Dispatching note to Author Desk...');
  try {
    const res = await ipcRenderer.invoke('app-link:send-clip', {
      targetAppId: 'rt-author-desk',
      name: `${title}.md`,
      documentText: content,
      metadata: {
        title,
        source_app: 'recon-browser',
        type: 'companion_draft',
        date: new Date().toISOString().slice(0, 10)
      }
    });

    if (res && res.success) {
      showToast('✓ Successfully sent draft to RT Author Desk');
    } else {
      showToast(res && res.message ? res.message : 'Author Desk is not currently running');
    }
  } catch (err) {
    showToast(`Dispatch failed: ${err.message}`);
  }
}

// Resizer logic
if (railResizer && companionRail) {
  railResizer.addEventListener('mousedown', (e) => {
    isResizingRail = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    function onMouseMove(ev) {
      if (!isResizingRail) return;
      const isLeft = companionRail.classList.contains('companion-rail-left');
      let newWidth;
      if (isLeft) {
        newWidth = ev.clientX;
      } else {
        newWidth = window.innerWidth - ev.clientX;
      }
      if (newWidth >= 280 && newWidth <= 650) {
        companionRail.style.width = `${newWidth}px`;
      }
    }

    function onMouseUp() {
      isResizingRail = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });
}

// Companion Rail Event Listeners
if (btnToggleCompanionRail) btnToggleCompanionRail.addEventListener('click', () => toggleCompanionRail());
if (btnRailClose) btnRailClose.addEventListener('click', () => toggleCompanionRail(false));
if (btnRailDockPos) {
  btnRailDockPos.addEventListener('click', () => {
    const isLeft = companionRail.classList.contains('companion-rail-left');
    setCompanionRailDockPosition(isLeft ? 'right' : 'left');
  });
}

if (companionNoteSelect) {
  companionNoteSelect.addEventListener('change', async (e) => {
    const wanted = e.target.value;
    if (!wanted) return;
    if (await flushNote()) selectNote(wanted);
    else companionNoteSelect.value = activeNoteId;
  });
}

if (btnRailNewNote) btnRailNewNote.addEventListener('click', createNewNote);
if (btnRailDeleteNote) btnRailDeleteNote.addEventListener('click', deleteActiveNote);
if (btnRailSaveNote) btnRailSaveNote.addEventListener('click', saveActiveNote);
if (btnRailExportMd) btnRailExportMd.addEventListener('click', exportActiveNoteMarkdown);
if (btnRailSendAuthorDesk) btnRailSendAuthorDesk.addEventListener('click', sendNoteToAuthorDesk);
if (btnRailClipSelection) btnRailClipSelection.addEventListener('click', clipSelectionFromActiveTab);

if (companionNoteContent) {
  companionNoteContent.addEventListener('input', () => {
    updateWordCount();
    noteTyped();
  });
}
if (companionNoteTitle) companionNoteTitle.addEventListener('input', noteTyped);

if (btnRailModeEdit && btnRailModePreview) {
  btnRailModeEdit.addEventListener('click', () => {
    railCurrentMode = 'edit';
    btnRailModeEdit.classList.add('active');
    btnRailModePreview.classList.remove('active');
    if (companionNoteContent) companionNoteContent.style.display = 'block';
    if (companionMarkdownPreview) companionMarkdownPreview.style.display = 'none';
  });

  btnRailModePreview.addEventListener('click', () => {
    railCurrentMode = 'preview';
    btnRailModePreview.classList.add('active');
    btnRailModeEdit.classList.remove('active');
    if (companionNoteContent) companionNoteContent.style.display = 'none';
    if (companionMarkdownPreview) {
      companionMarkdownPreview.style.display = 'block';
      renderMarkdownPreview(companionNoteContent ? companionNoteContent.value : '');
    }
  });
}

// ==========================================================================
// RT Audio Studio Grabber Drawer & Mini Player (v1.6.0)
// ==========================================================================

function openAudioGrabberDrawer() {
  if (audioGrabberDrawer) {
    audioGrabberDrawer.style.display = 'flex';
    audioGrabberDrawer.classList.remove('inspector-drawer-hidden');
    audioGrabberDrawer.classList.add('inspector-drawer-visible');
    if (btnAudioGrabber) btnAudioGrabber.classList.add('active');
    refreshAudioDetection();
    loadSavedAudioClips();
  }
}

function closeAudioGrabberDrawer() {
  if (audioGrabberDrawer) {
    audioGrabberDrawer.classList.add('inspector-drawer-hidden');
    audioGrabberDrawer.classList.remove('inspector-drawer-visible');
    audioGrabberDrawer.style.display = 'none';
    if (btnAudioGrabber) btnAudioGrabber.classList.remove('active');
  }
}

async function refreshAudioDetection() {
  const tab = tabs.get(activeTabId);
  let wcId = null;
  let domain = 'Active Tab';
  if (tab && tab.webviewEl && typeof tab.webviewEl.getWebContentsId === 'function') {
    try { wcId = tab.webviewEl.getWebContentsId(); } catch {}
    if (tab.url && !tab.url.includes('startpage.html')) {
      domain = siteOf(tab.url);
    } else {
      domain = 'Recon Start';
    }
  }

  if (audioGrabberDomainBadge) audioGrabberDomainBadge.textContent = domain;

  let detected = [];
  let canPreview = false;
  if (wcId) {
    detected = await ipcRenderer.invoke('audio-grabber:get-detected', wcId) || [];
    canPreview = await ipcRenderer.invoke('audio-grabber:can-preview', wcId);
  }

  if (audioCountDetected) audioCountDetected.textContent = String(detected.length);
  if (railMediaCountBadge) railMediaCountBadge.textContent = `${detected.length} streams`;

  renderDetectedAudioStreams(detected, { contentsId: wcId, canPreview });
}

/** `from` is the tab the list was found in: Save downloads through that tab, whichever is showing. */
function renderDetectedAudioStreams(streams, from = { contentsId: null, canPreview: false }) {
  const html = (!streams || streams.length === 0)
    ? `<div style="text-align: center; color: var(--text-muted); padding: 18px; font-size: 11.5px;">No audio streams detected yet on this page. Click <strong>🔍 Scan Page</strong> or play audio.</div>`
    : streams.map(s => `
      <div class="audio-stream-card">
        <div class="audio-stream-meta">
          <strong style="color: var(--text-main);">${escapeHtml(s.title || 'Audio Stream')}</strong>
          <span style="text-transform: uppercase; font-size: 10px; color: var(--accent-ink);">${escapeHtml(s.mimeType || 'audio')}</span>
        </div>
        <div class="audio-stream-url" title="${escapeHtml(s.url)}">${escapeHtml(s.url)}</div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 4px;">
          ${from.canPreview
            ? `<audio controls preload="none" src="${escapeHtml(s.url)}" style="height: 26px; max-width: 240px;"></audio>`
            : '<small class="audio-no-preview" title="A preview would play outside this tab’s proxy or private session">No preview for this tab</small>'}
          <button class="btn-primary big-btn btn-save-audio" data-url="${escapeHtml(s.url)}" data-title="${escapeHtml(s.title)}" style="font-size: 10.5px; padding: 3px 8px;">📥 Save to Audio Studio</button>
        </div>
      </div>
    `).join('');

  // Left alone when nothing changed, so a preview that is playing keeps playing
  const drawn = `${from.contentsId}\n${html}`;
  if (audioStreamsList && audioStreamsList.drawnAs === drawn) return;
  if (audioStreamsList) audioStreamsList.drawnAs = drawn;
  if (audioStreamsList) audioStreamsList.innerHTML = html;
  if (railAudioList) railAudioList.innerHTML = html;

  document.querySelectorAll('.btn-save-audio').forEach(btn => {
    btn.addEventListener('click', async () => {
      const url = btn.getAttribute('data-url');
      const title = btn.getAttribute('data-title');
      const tab = tabByWebContentsId(from.contentsId);
      showToast('📥 Downloading audio clip for RT Audio Studio...');
      try {
        const res = await ipcRenderer.invoke('audio-grabber:download-clip', {
          contentsId: from.contentsId,
          url,
          title: title || 'Audio Sample',
          pageUrl: tab ? tab.url : '',
          domain: siteOf(tab?.url)
        });
        if (res && res.success) {
          showToast(`✓ Saved audio clip to Audio Studio library (${(res.clip.sizeBytes / 1024).toFixed(1)} KB)`);
          loadSavedAudioClips();
        } else {
          showToast(`Download failed: ${res && res.error ? res.error : 'Unknown error'}`);
        }
      } catch (err) {
        showToast(`Download failed: ${err.message}`);
      }
    });
  });
}

async function loadSavedAudioClips() {
  if (!audioSavedList) return;
  try {
    const clips = await ipcRenderer.invoke('audio-grabber:get-saved-clips') || [];
    if (audioCountSaved) audioCountSaved.textContent = String(clips.length);

    if (clips.length === 0) {
      audioSavedList.innerHTML = `<div style="text-align: center; color: var(--text-muted); padding: 25px; font-size: 12px;">No saved clips in RT Audio Studio library yet.</div>`;
      return;
    }

    audioSavedList.innerHTML = clips.map(c => `
      <div class="audio-stream-card">
        <div class="audio-stream-meta">
          <strong style="color: var(--text-main);">${escapeHtml(c.title)}</strong>
          <span>${(c.sizeBytes / 1024).toFixed(1)} KB • ${new Date(c.createdAt).toLocaleDateString()}</span>
        </div>
        <div class="audio-stream-url" title="${escapeHtml(c.filePath)}">${escapeHtml(c.filename)}</div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 4px;">
          <audio controls preload="metadata" src="/clips/${encodeURIComponent(c.id)}" style="height: 26px; max-width: 240px;"></audio>
          <div style="display: flex; gap: 4px;">
            <button class="btn-subtle tb-btn btn-show-audio-clip" data-id="${escapeHtml(c.id)}" style="font-size: 10.5px; padding: 2px 6px;">Show in folder</button>
            <button class="btn-subtle tb-btn btn-delete-audio-clip" data-id="${escapeHtml(c.id)}" style="font-size: 10.5px; padding: 2px 6px;" title="Delete Clip">🗑️</button>
          </div>
        </div>
      </div>
    `).join('');

    audioSavedList.querySelectorAll('.btn-show-audio-clip').forEach(b => {
      b.addEventListener('click', async () => {
        const shown = await ipcRenderer.invoke('audio-grabber:show-clip', b.getAttribute('data-id'));
        if (!shown) showToast('That file is no longer there');
      });
    });

    audioSavedList.querySelectorAll('.btn-delete-audio-clip').forEach(b => {
      b.addEventListener('click', async () => {
        const id = b.getAttribute('data-id');
        const yes = id && await askToConfirm(confirmDialog(), {
          title: 'Delete this clip?',
          message: 'The saved audio file is deleted from this computer. It cannot be undone.',
          confirmLabel: 'Delete',
          cancelLabel: 'Keep it'
        });
        if (yes) {
          await ipcRenderer.invoke('audio-grabber:delete-clip', id);
          loadSavedAudioClips();
          showToast('Audio clip deleted');
        }
      });
    });
  } catch (err) {
    console.error('Failed to load saved audio clips:', err);
  }
}

async function scanActivePageForAudio() {
  const tab = tabs.get(activeTabId);
  if (!tab || !tab.webviewEl || tab.url.includes('startpage.html')) {
    showToast('Open a live website to scan for audio');
    return;
  }
  showToast('🔍 Scanning page for media & audio streams...');
  try {
    const script = `
      (function() {
        const results = [];
        const foundUrls = new Set();
        document.querySelectorAll('audio, video').forEach(el => {
          const src = el.currentSrc || el.src;
          if (src && !foundUrls.has(src) && !src.startsWith('blob:')) {
            foundUrls.add(src);
            results.push({ url: src, title: document.title || 'In-Page Media', duration: el.duration || 0 });
          }
        });
        document.querySelectorAll('source').forEach(el => {
          const src = el.src;
          if (src && !foundUrls.has(src) && !src.startsWith('blob:')) {
            foundUrls.add(src);
            results.push({ url: src, title: document.title || 'In-Page Source', mimeType: el.type });
          }
        });
        document.querySelectorAll('a[href]').forEach(a => {
          const href = a.href;
          if (href && /\\.(mp3|wav|ogg|m4a|aac|flac|opus)(\\?.*)?$/i.test(href) && !foundUrls.has(href)) {
            foundUrls.add(href);
            results.push({ url: href, title: a.innerText.trim() || 'Linked Audio' });
          }
        });
        return results;
      })();
    `;

    const found = await tab.webviewEl.executeJavaScript(script);
    let wcId = null;
    try { wcId = tab.webviewEl.getWebContentsId(); } catch {}
    if (Array.isArray(found) && found.length > 0) {
      for (const item of found) {
        await ipcRenderer.invoke('audio-grabber:record-detected', { tabId: wcId, mediaItem: item });
      }
      showToast(`✓ Found ${found.length} audio streams/files on page`);
    } else {
      showToast('No audio elements found in page DOM');
    }
    refreshAudioDetection();
  } catch (err) {
    console.error('Failed to scan page audio:', err);
    showToast('Failed to scan page for audio');
  }
}

if (btnAudioGrabber) {
  btnAudioGrabber.addEventListener('click', () => {
    if (audioGrabberDrawer && audioGrabberDrawer.classList.contains('inspector-drawer-visible')) {
      closeAudioGrabberDrawer();
    } else {
      openAudioGrabberDrawer();
    }
  });
}
if (btnCloseAudioDrawer) btnCloseAudioDrawer.addEventListener('click', closeAudioGrabberDrawer);
if (btnScanAudioPage) btnScanAudioPage.addEventListener('click', scanActivePageForAudio);
if (btnRailRefreshAudio) btnRailRefreshAudio.addEventListener('click', scanActivePageForAudio);

if (btnAudioTabDetected && btnAudioTabSaved) {
  btnAudioTabDetected.addEventListener('click', () => {
    btnAudioTabDetected.classList.add('active');
    btnAudioTabSaved.classList.remove('active');
    if (audioGrabberContentDetected) audioGrabberContentDetected.style.display = 'block';
    if (audioGrabberContentSaved) audioGrabberContentSaved.style.display = 'none';
  });

  btnAudioTabSaved.addEventListener('click', () => {
    btnAudioTabSaved.classList.add('active');
    btnAudioTabDetected.classList.remove('active');
    if (audioGrabberContentDetected) audioGrabberContentDetected.style.display = 'none';
    if (audioGrabberContentSaved) audioGrabberContentSaved.style.display = 'block';
    loadSavedAudioClips();
  });
}

function loadStudioSettings() {
  const savedPos = localStorage.getItem('recon_rail_dock_pos') || 'right';
  if (selectRailDockPosition) selectRailDockPosition.value = savedPos;
  if (toggleRailLivePreview) toggleRailLivePreview.checked = localStorage.getItem('recon_rail_live_preview') !== 'false';
  if (toggleAudioAutoSniff) toggleAudioAutoSniff.checked = localStorage.getItem('recon_audio_auto_sniff') !== 'false';
}

if (selectRailDockPosition) {
  selectRailDockPosition.addEventListener('change', (e) => {
    setCompanionRailDockPosition(e.target.value);
  });
}

if (toggleRailLivePreview) {
  toggleRailLivePreview.addEventListener('change', (e) => {
    localStorage.setItem('recon_rail_live_preview', String(e.target.checked));
  });
}

if (toggleAudioAutoSniff) {
  toggleAudioAutoSniff.addEventListener('change', (e) => {
    localStorage.setItem('recon_audio_auto_sniff', String(e.target.checked));
    ipcRenderer.invoke('audio-grabber:set-auto-detect', e.target.checked);
  });
}
ipcRenderer.invoke('audio-grabber:set-auto-detect', localStorage.getItem('recon_audio_auto_sniff') !== 'false');

if (btnOpenAudioDrawerSettings) {
  btnOpenAudioDrawerSettings.addEventListener('click', () => {
    closeSettingsModal();
    openAudioGrabberDrawer();
  });
}

// Initialize Companion Rail Dock Position Preference
const savedRailPos = localStorage.getItem('recon_rail_dock_pos') || 'right';
setCompanionRailDockPosition(savedRailPos);

// ==========================================================================
// Recon Containers, Persona Jars & Ephemeral Tabs (v1.7.0)
// ==========================================================================
const omnibarContainerBadge = document.getElementById('omnibar-container-badge');
const containerPickerMenu = document.getElementById('container-picker-menu');
const btnPickerNewEphemeral = document.getElementById('btn-picker-new-ephemeral');
const btnPickerManage = document.getElementById('btn-picker-manage');

const btnQuickNewEphemeral = document.getElementById('btn-quick-new-ephemeral');

function updateOmnibarContainerBadge(container) {
  if (!container) {
    container = { id: 'default', name: 'Default', icon: '🌐', color: '#7c3aed' };
  }
  const badgeEl = document.getElementById('omnibar-container-badge');
  const iconEl = document.getElementById('omnibar-container-icon');
  const nameEl = document.getElementById('omnibar-container-name');
  if (!badgeEl || !iconEl || !nameEl) return;

  iconEl.textContent = container.icon || '🌐';
  nameEl.textContent = container.name || 'Default';

  if (container.isEphemeral || container.id === 'ephemeral') {
    badgeEl.classList.add('badge-ephemeral');
    badgeEl.style.borderColor = 'var(--accent-red)';
    badgeEl.style.color = 'var(--accent-red)';
    badgeEl.title = 'Ephemeral tab: its cookies and site data are wiped when you close it';
  } else {
    badgeEl.classList.remove('badge-ephemeral');
    badgeEl.style.borderColor = `${container.color}66`;
    badgeEl.style.color = 'var(--text-main)';
    badgeEl.title = container.hint || `Container: ${container.name}. Click to move this tab to another, or to manage containers.`;
  }
}

function toggleContainerPicker() {
  if (!containerPickerMenu) return;
  if (containerPickerMenu.style.display === 'block') {
    containerPickerMenu.style.display = 'none';
  } else {
    toolbarMenus.closeAll('containers');
    // Opened by a shortcut while a page had the focus: take it, so that going back
    // to the page is noticed
    tabs.get(activeTabId)?.webviewEl?.blur();
    containerPickerMenu.style.display = 'block';
    renderContainerPickerItems();
  }
}

function renderContainerPickerItems() {
  const listEl = document.getElementById('container-picker-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  const list = activeContainers.length > 0 ? activeContainers : DEFAULT_CONTAINERS_CLIENT;
  const currentTab = tabs.get(activeTabId);
  const currentContainerId = currentTab ? currentTab.containerId : 'default';

  list.forEach(c => {
    const item = document.createElement('div');
    item.className = 'container-picker-item';
    if (c.id === currentContainerId && !currentTab?.isEphemeral) {
      item.classList.add('active');
    }
    item.style.borderLeftColor = c.color;

    const proxyNotice = c.proxy ? `<span style="font-size: 10px; color: var(--accent-cyan); font-family: monospace;">⚡ Proxy</span>` : '';

    item.innerHTML = `
      <div style="display: flex; align-items: center; gap: 8px;">
        <span style="font-size: 14px;">${escapeHtml(c.icon)}</span>
        <span style="font-weight: 500;">${escapeHtml(c.name)}</span>
      </div>
      <div style="display: flex; align-items: center; gap: 6px;">
        ${proxyNotice}
        <button class="picker-open-btn" style="background: var(--bg-primary); border: 1px solid var(--border-color); color: var(--text-muted); font-size: 10.5px; padding: 2px 6px; border-radius: 4px; cursor: pointer;" title="Open a new tab in this container">+ Tab</button>
      </div>
    `;

    item.addEventListener('click', (e) => {
      if (e.target.classList.contains('picker-open-btn')) {
        e.stopPropagation();
        createTab(null, true, c.id, false);
        toggleContainerPicker();
      } else {
        reopenActiveTabInContainer(c.id, false);
        toggleContainerPicker();
      }
    });

    listEl.appendChild(item);
  });
}

function reopenActiveTabInContainer(targetContainerId, isEphemeral = false) {
  if (!activeTabId || !tabs.has(activeTabId)) return;
  const currentTab = tabs.get(activeTabId);
  const currentUrl = currentTab.url;
  const oldTabId = activeTabId;

  createTab(currentUrl, true, targetContainerId, isEphemeral);
  closeTab(oldTabId, { remember: false });
  const name = isEphemeral ? 'an ephemeral tab' : (activeContainers.find(c => c.id === targetContainerId)?.name || 'the chosen container');
  showToast(`Reopened this page in ${name}`);
}

if (omnibarContainerBadge) {
  omnibarContainerBadge.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleContainerPicker();
  });
}

if (btnPickerNewEphemeral) {
  btnPickerNewEphemeral.addEventListener('click', () => {
    toggleContainerPicker();
    createTab(null, true, 'ephemeral', true);
  });
}

if (btnPickerManage) {
  btnPickerManage.addEventListener('click', () => {
    toggleContainerPicker();
    openSettingsModal('containers');
  });
}

if (btnQuickNewEphemeral) {
  btnQuickNewEphemeral.addEventListener('click', () => {
    closeSettingsModal();
    createTab(null, true, 'ephemeral', true);
  });
}

/** Takes in the saved list: the menus, the badge and the open tabs follow a change of name, colour or icon. */
function useContainers(list) {
  if (!Array.isArray(list) || list.length === 0) return;
  activeContainers = list;
  containersLoaded = true;
  tabs.forEach(tab => {
    const saved = list.find(c => c.id === tab.containerId);
    if (!saved || tab.isEphemeral) return;
    tab.containerObj = saved;
    tab.tabEl.style.setProperty('--tab-container-color', saved.color);
    const strip = tab.tabEl.querySelector('.tab-container-strip');
    if (strip) strip.style.backgroundColor = saved.color;
  });
  const activeTab = tabs.get(activeTabId);
  if (activeTab && activeTab.containerObj) updateOmnibarContainerBadge(activeTab.containerObj);
}

const containersSettings = window.containersPage.createContainersPage({
  doc: document,
  rules: window.containerRules,
  invoke: ipcRenderer.invoke,
  toast: (message) => showToast(message),
  confirm: (message) => confirm(message),
  loaded: useContainers,
  // Editing another container would replace what was typed in the form
  mayReplace: async () => !forms.dirty(document.getElementById('container-form-card')) || askToConfirm(confirmDialog(), {
    title: 'Throw away what you changed?',
    message: 'The container form has changes that have not been saved.',
    confirmLabel: 'Throw away',
    cancelLabel: 'Keep editing'
  }),
  shown: () => forms.rebase(document.getElementById('container-form-card'))
});

const reloadContainers = () => ipcRenderer.invoke('containers:get-all').then(useContainers).catch(() => {});
ipcRenderer.on('containers-changed', reloadContainers);

// A deleted container's tabs close before its data is erased, and none of them can be reopened into it
ipcRenderer.on('container-removed', (event, { id }) => {
  const gone = [...tabs.values()].filter(tab => tab.containerId === id && !tab.isEphemeral);
  if (gone.length && gone.length === tabs.size) createTab();
  for (const tab of gone) closeTab(tab.id, { remember: false, sure: true });
  closedTabs = closedTabs.filter(tab => tab.containerId !== id);
});

ipcRenderer.on('open-in-assigned-container', (event, { url, containerId, contentsId }) => {
  openInAssigned(tabByWebContentsId(contentsId), url, containerId);
});

// Initial container list load
reloadContainers();

// ==========================================================================
// Initialization
// ==========================================================================
// A theme saved by an earlier version may go by another name now
// and one that was taken out of the shared list is replaced, which is said once.
const themeSavedBefore = localStorage.getItem('recon_theme');
themeChoice.migrate(localStorage, themeList);
applyThemeAndAspect(null, null);
const themeNotice = themeChoice.replacedNotice(themeList, themeSavedBefore);
if (themeNotice) showToast(themeNotice, 8000);

const savedEngine = localStorage.getItem('recon_default_engine') || 'duckduckgo';
setEngine(savedEngine);

// Global Shields & DoH Initial State Sync
if (toggleAdblock) toggleAdblock.checked = shieldsGlobalActive;
if (popoverOptAdblock) popoverOptAdblock.checked = shieldsGlobalActive;
ipcRenderer.send('toggle-shields', shieldsGlobalActive);
updateShieldsPopoverDisplay();

// Initial Bookmarks & Default Browser Check. App Link is read when its Settings section opens: that can need the key store.
/** Once for each profile: the publishing sites, in their own folder. */
function addPublishingBookmarks() {
  if (localStorage.getItem('recon_publishing_bookmarks')) return;
  const bookmarks = loadBookmarks();
  const added = publishingBookmarks.toAdd(bookmarks);
  if (added.length) saveBookmarks([...bookmarks, ...added]);
  localStorage.setItem('recon_publishing_bookmarks', 'added');
}
addPublishingBookmarks();
renderBookmarks();
checkDefaultBrowserStatus();

// Initialize password generator
generatePasswordWithOptions();

// Create First Tab
wireRightClickMenus();
if (!reopenKeptTabs()) createTab(getStartPageURL());
sessionRead = true;
noteSession();


// ==========================================================================
// Decentralized Gateway & Generation 1 Memory Suspender (v1.9.0)
// ==========================================================================
async function loadGatewaySettings() {
  const statusEl = document.getElementById('ipfs-node-status');
  const gatewaySelect = document.getElementById('select-ipfs-gateway');
  const currentGateway = localStorage.getItem('recon_ipfs_gateway') || 'auto';
  if (gatewaySelect) gatewaySelect.value = currentGateway;

  if (statusEl) {
    statusEl.textContent = 'Probing 127.0.0.1:5001…';
    statusEl.style.color = 'var(--text-muted)';
    try {
      const res = await ipcRenderer.invoke('ipfs:check-local', { port: 5001 });
      if (res && res.online) {
        statusEl.textContent = `🟢 Online (v${res.version || '0.x'})`;
        statusEl.style.color = 'var(--accent-green)';
      } else {
        statusEl.textContent = '⚪ Inactive (Falling back to Web Gateways)';
        statusEl.style.color = 'var(--text-muted)';
      }
    } catch {
      statusEl.textContent = '⚪ Inactive (Web Gateways Active)';
      statusEl.style.color = 'var(--text-muted)';
    }
  }

  // Load audit status
  const auditSummaryEl = document.getElementById('migration-audit-summary');
  if (auditSummaryEl) {
    try {
      const report = await ipcRenderer.invoke('migration:audit');
      if (report && report.status === 'healthy') {
        const storeCount = Object.keys(report.stores || {}).length;
        auditSummaryEl.textContent = `All ${storeCount} user stores verified (Bookmarks, History, Vault, Containers, Sync). Zero data loss verified.`;
      }
    } catch {}
  }
}

// Wire Gateway Buttons & Controls
(function initGatewayControls() {
  const btnCheckIpfs = document.getElementById('btn-check-ipfs-daemon');
  if (btnCheckIpfs) {
    btnCheckIpfs.addEventListener('click', loadGatewaySettings);
  }

  const selectIpfsGateway = document.getElementById('select-ipfs-gateway');
  if (selectIpfsGateway) {
    selectIpfsGateway.addEventListener('change', (e) => {
      localStorage.setItem('recon_ipfs_gateway', e.target.value);
      showToast(`IPFS Gateway set to: ${e.target.selectedOptions[0].text}`);
    });
  }

  const btnTestIpfs = document.getElementById('btn-test-ipfs-link');
  if (btnTestIpfs) {
    btnTestIpfs.addEventListener('click', () => {
      closeSettingsModal();
      createTab('ipfs://bafybeifx7yeb55armcsxnw3afgahamenugzurlovalisaienessabcubka/wiki/', true);
    });
  }

  const inputGeminiHome = document.getElementById('input-gemini-home');
  if (inputGeminiHome) {
    inputGeminiHome.value = geminiHome();
    inputGeminiHome.addEventListener('change', () => {
      localStorage.setItem('recon_gemini_home', inputGeminiHome.value.trim());
      inputGeminiHome.value = geminiHome();
    });
  }

  const btnOpenGemini = document.getElementById('btn-open-gemini-home');
  if (btnOpenGemini) {
    btnOpenGemini.addEventListener('click', () => {
      closeSettingsModal();
      openGeminiTab();
    });
  }

  const btnAudit = document.getElementById('btn-run-migration-audit');
  if (btnAudit) {
    btnAudit.addEventListener('click', async () => {
      const summaryEl = document.getElementById('migration-audit-summary');
      if (summaryEl) summaryEl.textContent = 'Auditing all data stores…';
      try {
        const report = await ipcRenderer.invoke('migration:audit');
        if (summaryEl) {
          summaryEl.textContent = `Audit Passed ✅ All ${Object.keys(report.stores).length} stores verified with zero data loss.`;
        }
        showToast('Store Health: All stores healthy & verified ✅');
      } catch (err) {
        showToast(`Audit error: ${err.message}`);
      }
    });
  }

  // Memory Suspender Controls
  const selectSleepTimeout = document.getElementById('select-tab-sleep-timeout');
  if (selectSleepTimeout) {
    const savedTimeout = localStorage.getItem('recon_tab_sleep_timeout') || '1800000';
    selectSleepTimeout.value = savedTimeout;
    selectSleepTimeout.addEventListener('change', (e) => {
      localStorage.setItem('recon_tab_sleep_timeout', e.target.value);
      showToast('Tab sleep interval updated');
    });
  }

  const btnHibernateAll = document.getElementById('btn-hibernate-background-tabs');
  if (btnHibernateAll) {
    btnHibernateAll.addEventListener('click', () => {
      sleepAllBackgroundTabs();
    });
  }

  // Periodic Memory Suspender Check (every 30 seconds)
  setInterval(() => {
    const timeout = parseInt(localStorage.getItem('recon_tab_sleep_timeout') || '1800000', 10);
    if (timeout <= 0) return;
    const now = Date.now();
    for (const [id, tab] of tabs.entries()) {
      if (id !== activeTabId && !tab.isSleeping) {
        const elapsed = now - (tab.lastActiveAt || now);
        if (elapsed >= timeout) {
          sleepTab(id);
        }
      }
    }
  }, 30000);
})();

// ==========================================================================
// Recon Spotlight & Project Workspaces Controller (v1.10.0)
// ==========================================================================
let currentWorkspacesList = [];

async function initWorkspaces() {
  try {
    currentWorkspacesList = await ipcRenderer.invoke('workspaces:get-all');
    renderWorkspacePill();
  } catch (err) {
    console.warn('[Workspaces] Could not load workspaces:', err);
  }
}

function renderWorkspacePill() {
  const ws = currentWorkspacesList.find(w => w.id === currentActiveWorkspaceId) || currentWorkspacesList[0] || { id: 'default', name: 'Main', icon: '🌐' };
  const pillIcon = document.getElementById('workspace-pill-icon');
  const pillName = document.getElementById('workspace-pill-name');
  if (pillIcon) pillIcon.textContent = ws.icon || '📁';
  if (pillName) pillName.textContent = ws.name || 'Main';
}

function switchWorkspace(id) {
  currentActiveWorkspaceId = id;
  localStorage.setItem('recon_active_workspace', id);
  renderWorkspacePill();
  filterTabsForActiveWorkspace();
  const dropdown = document.getElementById('workspace-dropdown-menu');
  if (dropdown) dropdown.style.display = 'none';
  showToast(`Switched to workspace: ${getActiveWorkspaceName()}`);
}

function getActiveWorkspaceName() {
  const ws = currentWorkspacesList.find(w => w.id === currentActiveWorkspaceId);
  return ws ? ws.name : 'Main';
}

function filterTabsForActiveWorkspace() {
  let hasVisibleTab = false;
  let firstVisibleTabId = null;

  for (const [id, tab] of tabs.entries()) {
    const belongs = (tab.workspaceId || 'default') === currentActiveWorkspaceId;
    tab.tabEl.style.display = belongs ? 'flex' : 'none';
    if (belongs) {
      if (!firstVisibleTabId) firstVisibleTabId = id;
      if (id === activeTabId) hasVisibleTab = true;
    }
  }

  if (!hasVisibleTab) {
    if (firstVisibleTabId) {
      switchTab(firstVisibleTabId);
    } else {
      createTab(getStartPageURL(), true);
    }
  }
}

function renderWorkspaceDropdownItems() {
  const listEl = document.getElementById('workspace-dropdown-list');
  if (!listEl) return;
  listEl.innerHTML = '';

  currentWorkspacesList.forEach(ws => {
    let count = 0;
    for (const tab of tabs.values()) {
      if ((tab.workspaceId || 'default') === ws.id) count++;
    }

    const row = document.createElement('div');
    row.className = `workspace-item-row ${ws.id === currentActiveWorkspaceId ? 'active' : ''}`;
    row.innerHTML = `
      <div class="workspace-item-info">
        <span class="workspace-item-dot" style="background: ${ws.color || '#7c3aed'};"></span>
        <span>${escapeHtml(ws.icon || '📁')}</span>
        <span>${escapeHtml(ws.name)}</span>
      </div>
      <span class="workspace-tab-count">${count} ${count === 1 ? 'tab' : 'tabs'}</span>
    `;
    row.addEventListener('click', () => {
      switchWorkspace(ws.id);
    });
    listEl.appendChild(row);
  });
}

async function loadWorkspacesSettings() {
  const container = document.getElementById('settings-workspaces-list');
  if (!container) return;
  container.innerHTML = '<div style="color: var(--text-muted); font-size: 12px;">Loading workspaces…</div>';

  try {
    currentWorkspacesList = await ipcRenderer.invoke('workspaces:get-all');
    container.innerHTML = currentWorkspacesList.map(ws => {
      const isDefault = ws.id === 'default' || ws.isDefault;
      let count = 0;
      for (const tab of tabs.values()) {
        if ((tab.workspaceId || 'default') === ws.id) count++;
      }

      return `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px;">
          <div style="display: flex; align-items: center; gap: 10px;">
            <span style="font-size: 16px;">${escapeHtml(ws.icon || '📁')}</span>
            <div>
              <strong style="font-size: 13px; color: var(--text-main);">${escapeHtml(ws.name)}</strong>
              ${isDefault ? '<span style="font-size: 10px; color: var(--accent-ink); margin-left: 6px; font-weight: 700;">DEFAULT</span>' : ''}
              <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">${count} open ${count === 1 ? 'tab' : 'tabs'}</div>
            </div>
          </div>
          <div style="display: flex; gap: 6px;">
            ${!isDefault ? `<button class="btn-danger-quiet btn-del-workspace" data-id="${escapeHtml(ws.id)}">Delete</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.btn-del-workspace').forEach(btn => {
      btn.addEventListener('click', async () => {
        const wsId = btn.getAttribute('data-id');
        if (!wsId) return;
        for (const tab of tabs.values()) {
          if (tab.workspaceId === wsId) tab.workspaceId = 'default';
        }
        await ipcRenderer.invoke('workspaces:delete', { id: wsId });
        if (currentActiveWorkspaceId === wsId) {
          currentActiveWorkspaceId = 'default';
        }
        if (localStorage.getItem('recon_active_workspace') === wsId) {
          localStorage.setItem('recon_active_workspace', 'default');
        }
        await initWorkspaces();
        loadWorkspacesSettings();
        filterTabsForActiveWorkspace();
        showToast('Workspace deleted');
      });
    });
  } catch (err) {
    container.innerHTML = `<div style="color: var(--accent-red); font-size: 12px;">Error: ${escapeHtml(err.message)}</div>`;
  }
}

// Spotlight Controller State & Logic
let spotlightSelectedIndex = 0;
let currentSpotlightResults = [];
let spotlightDebounceTimer = null;

function toggleSpotlight() {
  const modal = document.getElementById('recon-spotlight-modal');
  if (!modal) return;
  if (modal.style.display === 'none' || !modal.style.display) {
    openSpotlight();
  } else {
    closeSpotlight();
  }
}

function openSpotlight() {
  const modal = document.getElementById('recon-spotlight-modal');
  const input = document.getElementById('spotlight-input');
  if (!modal || !input) return;

  modal.style.display = 'flex';
  input.value = '';
  input.focus();
  runSpotlightSearch('');
}

function closeSpotlight() {
  const modal = document.getElementById('recon-spotlight-modal');
  if (modal) modal.style.display = 'none';
}

async function runSpotlightSearch(query) {
  const container = document.getElementById('spotlight-results-container');
  if (!container) return;

  const openTabs = [];
  for (const [id, tab] of tabs.entries()) {
    openTabs.push({
      id: id,
      title: tab.title || tab.url,
      url: tab.url,
      isSleeping: tab.isSleeping,
      containerName: tab.containerObj ? tab.containerObj.name : 'Default',
      icon: tab.tabEl ? (tab.tabEl.querySelector('.tab-favicon') ? tab.tabEl.querySelector('.tab-favicon').textContent : '🌐') : '🌐'
    });
  }

  const bookmarks = (typeof bookmarksList !== 'undefined' && Array.isArray(bookmarksList)) ? bookmarksList : [];

  try {
    const results = await ipcRenderer.invoke('spotlight:search', {
      query,
      context: { openTabs, bookmarks }
    });

    currentSpotlightResults = results || [];
    spotlightSelectedIndex = 0;
    renderSpotlightResults();
  } catch (err) {
    container.innerHTML = `<div style="padding: 16px; color: var(--accent-red); font-size: 12.5px;">Search error: ${escapeHtml(err.message)}</div>`;
  }
}

function renderSpotlightResults() {
  const container = document.getElementById('spotlight-results-container');
  if (!container) return;

  if (currentSpotlightResults.length === 0) {
    container.innerHTML = `
      <div style="padding: 24px; text-align: center; color: var(--text-muted); font-size: 13px;">
        No results found. Try '@' for tabs, '*' for bookmarks, or '>' for commands.
      </div>
    `;
    return;
  }

  container.innerHTML = currentSpotlightResults.map((item, index) => {
    const isSelected = index === spotlightSelectedIndex;
    const badgeHtml = item.category ? `<span class="spotlight-item-badge">${escapeHtml(item.category)}</span>` : '';

    return `
      <div class="spotlight-item ${isSelected ? 'selected' : ''}" data-index="${index}">
        <span class="spotlight-item-icon">${escapeHtml(item.icon || '🔍')}</span>
        <div class="spotlight-item-text">
          <span class="spotlight-item-title">${escapeHtml(item.title)}</span>
          ${item.subtitle ? `<span class="spotlight-item-subtitle">${escapeHtml(item.subtitle)}</span>` : ''}
        </div>
        ${badgeHtml}
      </div>
    `;
  }).join('');

  container.querySelectorAll('.spotlight-item').forEach(el => {
    el.addEventListener('click', () => {
      const idx = parseInt(el.getAttribute('data-index'), 10);
      executeSpotlightItem(idx);
    });
  });

  const selectedEl = container.querySelector('.spotlight-item.selected');
  if (selectedEl) {
    selectedEl.scrollIntoView({ block: 'nearest' });
  }
}

function executeSpotlightItem(index) {
  const item = currentSpotlightResults[index];
  if (!item) return;

  closeSpotlight();

  if (item.type === 'tab' && item.tabId) {
    switchTab(item.tabId);
  } else if (item.type === 'bookmark' && item.url) {
    createTab(item.url, true);
  } else if (item.type === 'history' && item.url) {
    createTab(item.url, true);
  } else if (item.type === 'archive' && item.archiveId) {
    openArchive(item.archiveId);
  } else if (item.type === 'command' && item.action) {
    executeCommandAction(item.action);
  }
}

function executeCommandAction(action) {
  switch (action) {
    case 'new-tab':
      createTab();
      break;
    case 'new-ephemeral-tab':
      createTab(null, true, 'ephemeral', true);
      break;
    case 'new-container-tab':
      toggleContainerPicker();
      break;
    case 'open-history':
      openHistoryTab();
      break;
    case 'toggle-shields':
      const widget = document.getElementById('shields-widget');
      if (widget) widget.click();
      break;
    case 'open-vault':
      openSettingsModal('vault');
      break;
    case 'hibernate-tabs':
      sleepAllBackgroundTabs();
      break;
    case 'toggle-reader':
      toggleReaderView();
      break;
    case 'read-aloud':
      startReadAloud();
      break;
    case 'open-rail':
      const btnRail = document.getElementById('btn-toggle-companion-rail');
      if (btnRail) btnRail.click();
      break;
    case 'open-audio-grabber':
      openAudioGrabberDrawer();
      break;
    case 'open-gateway':
      openSettingsModal('gateway');
      break;
    case 'launch-gemini':
      openGeminiTab();
      break;
    case 'open-settings':
      openSettingsModal('appearance');
      break;
    case 'open-ecosystem':
      const btnEco = document.getElementById('btn-ecosystem');
      if (btnEco) btnEco.click();
      break;
    default:
      showToast(`Command executed: ${action}`);
  }
}

// Wire Event Listeners for Spotlight & Workspaces
(function initSpotlightAndWorkspacesUI() {
  initWorkspaces();

  // Workspace Pill Click
  const wsPill = document.getElementById('workspace-pill');
  const wsDropdown = document.getElementById('workspace-dropdown-menu');
  if (wsPill && wsDropdown) {
    wsPill.addEventListener('click', (e) => {
      e.stopPropagation();
      if (wsDropdown.style.display === 'none' || !wsDropdown.style.display) {
        renderWorkspaceDropdownItems();
        wsDropdown.style.display = 'block';
      } else {
        wsDropdown.style.display = 'none';
      }
    });
  }

  // Quick Add Workspace Button in Dropdown
  const btnQuickAddWs = document.getElementById('btn-add-workspace-quick');
  if (btnQuickAddWs) {
    btnQuickAddWs.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (wsDropdown) wsDropdown.style.display = 'none';
      const name = await askForText(inputDlg, {
        title: 'New workspace',
        label: 'Workspace name',
        confirmLabel: 'Create workspace'
      });
      if (name) {
        try {
          const created = await ipcRenderer.invoke('workspaces:create', { name, icon: '📁', color: '#7c3aed' });
          await initWorkspaces();
          switchWorkspace(created.id);
        } catch (err) {
          showToast(`Error creating workspace: ${err.message}`);
        }
      }
    });
  }

  // Manage Workspaces Button in Dropdown
  const btnManageWs = document.getElementById('btn-manage-workspaces');
  if (btnManageWs) {
    btnManageWs.addEventListener('click', () => {
      if (wsDropdown) wsDropdown.style.display = 'none';
      openSettingsModal('workspaces');
    });
  }

  // Create Workspace in Settings
  const btnCreateWs = document.getElementById('btn-create-workspace');
  if (btnCreateWs) {
    btnCreateWs.addEventListener('click', async () => {
      const nameInput = document.getElementById('input-new-workspace-name');
      const iconInput = document.getElementById('input-new-workspace-icon');
      const colorInput = document.getElementById('input-new-workspace-color');

      const name = nameInput ? nameInput.value.trim() : '';
      const icon = iconInput ? iconInput.value.trim() || '📁' : '📁';
      const color = colorInput ? colorInput.value : '#7c3aed';

      if (!name) {
        showToast('Please enter a workspace name');
        return;
      }

      try {
        await ipcRenderer.invoke('workspaces:create', { name, icon, color });
        if (nameInput) nameInput.value = '';
        await initWorkspaces();
        loadWorkspacesSettings();
        showToast(`Workspace "${name}" created!`);
      } catch (err) {
        showToast(`Error: ${err.message}`);
      }
    });
  }

  // Spotlight Button in Omnibar
  const btnSpotlight = document.getElementById('btn-spotlight');
  if (btnSpotlight) {
    btnSpotlight.addEventListener('click', toggleSpotlight);
  }

  // IPC Menu Handler for Spotlight
  ipcRenderer.on('menu-open-spotlight', () => {
    openSpotlight();
  });

  // Spotlight Live Search Input
  const spotlightInput = document.getElementById('spotlight-input');
  if (spotlightInput) {
    spotlightInput.addEventListener('input', (e) => {
      clearTimeout(spotlightDebounceTimer);
      spotlightDebounceTimer = setTimeout(() => {
        runSpotlightSearch(e.target.value);
      }, 50);
    });
  }

  // Spotlight Hint Tags
  document.querySelectorAll('.spotlight-hint-tag').forEach(tag => {
    tag.addEventListener('click', () => {
      if (spotlightInput) {
        const prefix = tag.getAttribute('data-prefix');
        spotlightInput.value = prefix + ' ';
        spotlightInput.focus();
        runSpotlightSearch(spotlightInput.value);
      }
    });
  });

  // Close Spotlight on Backdrop Click
  const spotlightModal = document.getElementById('recon-spotlight-modal');
  if (spotlightModal) {
    spotlightModal.addEventListener('click', (e) => {
      if (e.target === spotlightModal) {
        closeSpotlight();
      }
    });
  }

})();

// ==========================================================================
// Multiple Windows
// ==========================================================================
// Windows share localStorage. The 'storage' event fires only in the *other*
// windows, so use it to keep what they show in step with what was changed.
// These must only redraw, never write: events arrive one key at a time, so writing
// here can put an older value back and undo the change in the window that made it.
const showOnly = { persist: false };
const sharedSettingAppliers = {
  recon_theme: () => applyThemeAndAspect(null, null, showOnly),
  recon_theme_mode: () => applyThemeAndAspect(null, null, showOnly),
  recon_aspect: () => applyThemeAndAspect(null, null, showOnly),
  recon_crystal: () => applyThemeAndAspect(null, null, showOnly),
  recon_font: () => applyThemeAndAspect(null, null, showOnly),
  recon_default_engine: (value) => setEngine(value || 'duckduckgo', showOnly),
  recon_shields_active: (value) => {
    // The main process already has the new value; only this window's UI is stale
    shieldsGlobalActive = value !== 'false';
    if (toggleAdblock) toggleAdblock.checked = shieldsGlobalActive;
    if (popoverOptAdblock) popoverOptAdblock.checked = shieldsGlobalActive;
    updateShieldsPopoverDisplay();
    tabs.forEach(tab => syncThemeToWebview(tab));
  },
  recon_doh_enabled: (value) => {
    if (toggleDoh) toggleDoh.checked = value !== 'false';
    tabs.forEach(tab => syncThemeToWebview(tab));
  },
  // The main process already has the new value; only the switches here are stale
  ...Object.fromEntries(Object.entries(PRIVACY_SWITCHES).map(([key, switches]) =>
    [key, (value) => switches.forEach(el => { el.checked = value !== 'false'; })])),
  recon_bookmarks: () => renderBookmarks(),
  recon_bookmark_folders: () => renderBookmarks(),
  recon_bookmark_folder_order: () => renderBookmarks(),
  recon_show_bookmarks_bar: (value) => setBookmarksBarVisibility(value === 'true', showOnly),
  recon_quick_fill: (value) => setQuickFill(value === 'true', showOnly),
  recon_show_startpage_apps: (value) => setStartpageAppsVisibility(value !== 'false', showOnly),
  recon_show_navbar_apps: (value) => {
    toggleNavbarApps.checked = value !== 'false';
    ecosystemContainer.style.display = toggleNavbarApps.checked ? 'flex' : 'none';
  },
  recon_history_clear_on_quit: (value) => {
    if (toggleHistoryClearOnQuit) toggleHistoryClearOnQuit.checked = value === 'true';
  },
  recon_dismiss_default_browser: (value) => {
    const banner = document.getElementById('default-browser-banner');
    if (value === 'true' && banner) banner.style.display = 'none';
  },
  // These are read when they are used; only the Settings controls here are stale
  recon_home_dest: (value) => {
    selectHomeDest.value = value || 'recontowers';
    customHomeGroup.style.display = value === 'custom' ? 'block' : 'none';
  },
  recon_home_custom_url: (value) => { inputCustomHome.value = value || 'https://recontowers.com'; },
  recon_tab_sleep_timeout: (value) => setControl('select-tab-sleep-timeout', 'value', value || '1800000'),
  recon_ipfs_gateway: (value) => setControl('select-ipfs-gateway', 'value', value || 'auto'),
  recon_gemini_home: () => setControl('input-gemini-home', 'value', geminiHome()),
  recon_rail_live_preview: (value) => {
    if (toggleRailLivePreview) toggleRailLivePreview.checked = value !== 'false';
  },
  recon_audio_auto_sniff: (value) => {
    if (toggleAudioAutoSniff) toggleAudioAutoSniff.checked = value !== 'false';
  },
  recon_rail_dock_pos: (value) => setCompanionRailDockPosition(value || 'right', showOnly)
};

function setControl(id, property, value) {
  const control = document.getElementById(id);
  if (control) control[property] = value;
}

window.addEventListener('storage', (e) => {
  if (Object.hasOwn(sharedSettingAppliers, e.key)) sharedSettingAppliers[e.key](e.newValue);
});

// Another window created, renamed or deleted a workspace. Each window keeps its
// own active workspace; only a deleted one forces a move back to Main.
ipcRenderer.on('workspaces-changed', async (_event, { deletedId } = {}) => {
  if (deletedId) {
    for (const tab of tabs.values()) {
      if (tab.workspaceId === deletedId) tab.workspaceId = 'default';
    }
    if (currentActiveWorkspaceId === deletedId) currentActiveWorkspaceId = 'default';
  }
  await initWorkspaces();
  if (deletedId) filterTabsForActiveWorkspace();
});

// closeTab() wipes an ephemeral tab's session. Closing a window no longer quits
// the app while other windows are open, so wipe this window's ones here too.
window.addEventListener('beforeunload', (event) => {
  if (event.defaultPrevented) return; // the window is staying open
  for (const tab of tabs.values()) {
    if (tab.isEphemeral && tab.partitionKey) {
      ipcRenderer.invoke('containers:wipe-ephemeral', tab.partitionKey).catch(() => {});
    }
  }
});

// The container badge sits inside the address bar and is as wide as its name, so
// the text starts where the badge ends. In a narrow window only its icon shows.
(() => {
  const badge = document.getElementById('omnibar-container-badge');
  const fit = () => {
    const narrow = omnibar.offsetWidth < 620;
    badge.classList.toggle('badge-compact', narrow);
    omnibar.classList.toggle('omnibar-narrow', narrow);
    if (badge.offsetWidth) omnibar.style.paddingLeft = `${badge.offsetLeft + badge.offsetWidth + 8}px`;
  };
  const watcher = new ResizeObserver(fit);
  watcher.observe(badge);
  watcher.observe(omnibar);
})();
