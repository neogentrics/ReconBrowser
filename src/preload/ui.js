'use strict';

/**
 * Preload for the browser window. The window has no Node access: this bridge is
 * all it can reach, and only for the channels listed here. A sandboxed preload
 * cannot require local files, so the lists live in this file.
 */
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = [
  'details:get', 'details:save',
  'app-link:clean-html', 'app-link:format-clip', 'app-link:get-status', 'app-link:pair-with',
  'app-link:send-clip', 'app-link:unlink', 'app-versions:check',
  'archive:delete', 'archive:get-all', 'archive:open', 'archive:save-active-tab', 'archive:search',
  'audio-grabber:can-preview', 'audio-grabber:delete-clip', 'audio-grabber:download-clip', 'audio-grabber:get-detected',
  'audio-grabber:get-saved-clips', 'audio-grabber:record-detected', 'audio-grabber:set-auto-detect', 'audio-grabber:show-clip',
  'companion:append-snippet', 'companion:delete-note', 'companion:export-note-md',
  'companion:get-notes', 'companion:save-note',
  'containers:clear-data', 'containers:delete', 'containers:get-all', 'containers:save', 'containers:test-proxy',
  'containers:wipe-ephemeral',
  'default-browser:set', 'default-browser:status', 'fonts:list', 'fonts:read', 'fonts:remove', 'fonts:write', 'downloads:act', 'downloads:choose-folder', 'downloads:get-settings', 'downloads:list', 'downloads:set-settings', 'gemini:fetch', 'get-app-info',
  'dns:explain-failure', 'dns:get', 'dns:set-provider', 'dns:test',
  'history:clear', 'history:clear-data', 'history:delete', 'history:get-all', 'history:get-grouped', 'history:start-tiles',
  'history:get-settings', 'history:set-settings', 'history:usage',
  'history:set-clear-on-quit', 'ipfs:check-local', 'ipfs:resolve', 'launch-or-open-app',
  'local-control:activity', 'local-control:add-connection', 'local-control:clear-activity',
  'local-control:get', 'local-control:revoke', 'local-control:set-enabled', 'local-control:share',
  'local-control:stop-all', 'local-control:unshare',
  'click:allow', 'click:get', 'click:remove', 'click:save',
  'menu:show', 'migration:audit', 'network-inspector:clear-logs', 'network-inspector:get-logs',
  'protection:allow', 'protection:check-typed', 'protection:get', 'protection:save',
  'reader:load-pictures',
  'session:get-setting', 'session:set-reopen',
  'shields:get-subscriptions', 'shields:save-subscriptions', 'spotlight:search',
  'tab-move:detach', 'tab-move:take',
  'sync:create-backup', 'sync:execute-now', 'sync:export-bookmarks-html', 'sync:export-vault-csv',
  'about:open-notices', 'update:check',
  'sync:get-config', 'sync:import-bookmarks-html', 'sync:import-vault-csv', 'sync:restore-backup',
  'sync:save-config', 'sync:select-folder', 'update:get-status',
  'voice:begin', 'voice:cancel', 'voice:cancel-download', 'voice:get-settings', 'voice:install', 'voice:remove',
  'voice:set-settings', 'voice:speak', 'voice:status', 'whats-new:get',
  'vault:copy-password', 'vault:delete', 'vault:generate-password', 'vault:get-all', 'vault:get-for-domain',
  'vault:get-password', 'vault:protection', 'vault:save',
  'workspaces:create', 'workspaces:delete', 'workspaces:get-all',
  'zapper:add-rule', 'zapper:get-rules', 'zapper:remove-rule'
];

const SEND = [
  'close:answer', 'close:window', 'close:form', 'typed:forget',
  'check-updates-manual', 'copy-to-clipboard', 'install-update-now', 'open-external-url',
  'session:update', 'set-privacy-options', 'set-site-shields', 'toggle-doh', 'toggle-shields', 'update:open-page',
  'tab-move:end', 'tab-move:offer',
  'local-control:active-tab', 'local-control:claude-tab', 'local-control:tab-asleep',
  'local-control:tab-awake', 'local-control:tab-closed'
];

const RECEIVE = [
  'adopt-tab', 'ask-before-closing', 'tab-moved-away',
  'container-removed', 'containers-changed', 'open-in-assigned-container',
  'archive-active-page', 'audio-grabber-open', 'bad-site-blocked', 'bookmark-active-tab', 'bookmark-link', 'click-held',
  'companion-append-active-selection', 'companion-append-selection', 'companion-toggle-rail',
  'copy-clip-as-markdown', 'dns-changed', 'local-control-changed', 'local-control-refused',
  'media-detected-update', 'menu-close-tab',
  'menu-new-claude-tab', 'menu-new-container-tab', 'menu-share-tab',
  'menu-new-ephemeral-tab', 'menu-new-tab', 'menu-open-files', 'menu-next-tab', 'menu-open-clip',
  'menu-open-history', 'menu-open-settings', 'menu-open-spotlight', 'menu-prev-tab',
  'downloads-changed', 'menu-open-downloads', 'menu-read-aloud', 'menu-reload', 'menu-set-aspect', 'menu-set-theme', 'menu-shortcuts',
  'menu-stop-reading', 'menu-toggle-reader',
  'menu-find', 'menu-find-next', 'menu-find-previous', 'menu-zoom-in', 'menu-zoom-out', 'menu-zoom-reset', 'menu-print',
  'menu-address-bar', 'menu-toggle-bookmarks', 'menu-toggle-bookmarks-bar', 'menu-bookmark-page', 'menu-toggle-vault', 'page-zoom',
  'menu-whats-new', 'open-about-dialog', 'open-clip-dialog',
  'open-external-links', 'open-link-container', 'open-link-ephemeral', 'open-link-new-tab', 'protection-changed',
  'shield-blocked-update',
  'tab-reopen-container', 'tab-reopen-ephemeral', 'trigger-element-zapper', 'updater-status',
  'voice-progress', 'workspaces-changed'
];

const check = (list, channel) => {
  if (!list.includes(channel)) throw new Error(`Channel not allowed: ${channel}`);
  return channel;
};

// Only the app's own window page gets the bridge
if (window.location.protocol === 'recon-app:' && window.location.host === 'app' && window.location.pathname === '/renderer/index.html') {
  // The shared theme list. Asked for at once: the window draws its theme before anything else.
  contextBridge.exposeInMainWorld('reconThemes', ipcRenderer.sendSync('themes:list'));
  contextBridge.exposeInMainWorld('reconThemeLists', ipcRenderer.sendSync('themes:lists'));
  // The fonts a person adds: plain files in the app's data folder, never sent anywhere
  contextBridge.exposeInMainWorld('reconFonts', {
    list: () => ipcRenderer.invoke('fonts:list'), read: (id) => ipcRenderer.invoke('fonts:read', id),
    write: (meta, bytes) => ipcRenderer.invoke('fonts:write', meta, bytes), remove: (id) => ipcRenderer.invoke('fonts:remove', id)
  });
  contextBridge.exposeInMainWorld('recon', {
    invoke: (channel, ...args) => ipcRenderer.invoke(check(INVOKE, channel), ...args),
    send: (channel, ...args) => ipcRenderer.send(check(SEND, channel), ...args),
    // The tabs to reopen: asked for before the first tab, and saved as the window goes
    takeSession: () => ipcRenderer.sendSync('session:take'),
    // Asked as a tab is closed, so answered before it returns
    hasTypedText: (contentsId) => ipcRenderer.sendSync('typed:has', contentsId),
    saveSessionNow: (tabs) => ipcRenderer.sendSync('session:save-now', tabs),
    // Answered before it returns, for a window that is closing: nothing else waits like this
    saveNoteNow: (note) => ipcRenderer.sendSync('companion:save-note-sync', note),
    on: (channel, listener) => {
      // The real event is not passed on: it would hand over ipcRenderer itself
      ipcRenderer.on(check(RECEIVE, channel), (_event, ...args) => listener(null, ...args));
    }
  });
}
