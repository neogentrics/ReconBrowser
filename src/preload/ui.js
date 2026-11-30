'use strict';

/**
 * Preload for the browser window. The window has no Node access: this bridge is
 * all it can reach, and only for the channels listed here. A sandboxed preload
 * cannot require local files, so the lists live in this file.
 */
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = [
  'app-link:clean-html', 'app-link:format-clip', 'app-link:get-status', 'app-link:pair-with',
  'app-link:send-clip', 'app-link:unlink', 'app-versions:check',
  'archive:delete', 'archive:get-all', 'archive:open', 'archive:save-active-tab', 'archive:search',
  'audio-grabber:delete-clip', 'audio-grabber:download-clip', 'audio-grabber:get-detected',
  'audio-grabber:get-saved-clips', 'audio-grabber:record-detected',
  'companion:append-snippet', 'companion:delete-note', 'companion:export-note-md',
  'companion:get-notes', 'companion:save-note',
  'containers:clear-data', 'containers:delete', 'containers:get-all', 'containers:save',
  'containers:wipe-ephemeral',
  'default-browser:set', 'default-browser:status', 'gemini:fetch', 'get-app-info',
  'dns:explain-failure', 'dns:get', 'dns:set-provider',
  'history:clear', 'history:delete', 'history:get-all', 'history:get-grouped',
  'history:set-clear-on-quit', 'ipfs:check-local', 'ipfs:resolve', 'launch-or-open-app',
  'local-control:activity', 'local-control:add-connection', 'local-control:clear-activity',
  'local-control:get', 'local-control:revoke', 'local-control:set-enabled', 'local-control:share',
  'local-control:stop-all', 'local-control:unshare',
  'migration:audit', 'network-inspector:clear-logs', 'network-inspector:get-logs',
  'ollama:ask', 'ollama:check', 'ollama:extract-claims', 'ollama:rewrite', 'ollama:summarize',
  'shields:get-subscriptions', 'shields:save-subscriptions', 'spotlight:search',
  'sync:create-backup', 'sync:execute-now', 'sync:export-bookmarks-html', 'sync:export-vault-csv',
  'sync:get-config', 'sync:import-bookmarks-html', 'sync:import-vault-csv', 'sync:restore-backup',
  'sync:save-config', 'sync:select-folder', 'update:get-status',
  'vault:delete', 'vault:generate-password', 'vault:get-all', 'vault:get-for-domain', 'vault:save',
  'workspaces:create', 'workspaces:delete', 'workspaces:get-all',
  'zapper:add-rule', 'zapper:get-rules', 'zapper:remove-rule'
];

const SEND = [
  'check-updates-manual', 'copy-to-clipboard', 'install-update-now', 'open-external-url',
  'set-privacy-options', 'set-site-shields', 'toggle-doh', 'toggle-shields', 'update:open-page',
  'local-control:active-tab', 'local-control:claude-tab', 'local-control:tab-asleep',
  'local-control:tab-awake', 'local-control:tab-closed'
];

const RECEIVE = [
  'archive-active-page', 'audio-grabber-open', 'bookmark-active-tab', 'bookmark-link',
  'companion-append-active-selection', 'companion-append-selection', 'companion-toggle-rail',
  'copy-clip-as-markdown', 'dns-changed', 'local-control-changed', 'local-control-refused',
  'media-detected-update', 'menu-close-tab',
  'menu-new-claude-tab', 'menu-new-container-tab', 'menu-share-tab',
  'menu-new-ephemeral-tab', 'menu-new-tab', 'menu-next-tab', 'menu-open-clip',
  'menu-open-history', 'menu-open-settings', 'menu-open-spotlight', 'menu-prev-tab',
  'menu-read-aloud', 'menu-reload', 'menu-set-aspect', 'menu-set-theme', 'menu-shortcuts',
  'menu-stop-reading', 'menu-toggle-reader', 'open-about-dialog', 'open-clip-dialog',
  'open-link-container', 'open-link-ephemeral', 'open-link-new-tab', 'shield-blocked-update',
  'tab-reopen-container', 'tab-reopen-ephemeral', 'trigger-element-zapper', 'updater-status',
  'workspaces-changed'
];

const check = (list, channel) => {
  if (!list.includes(channel)) throw new Error(`Channel not allowed: ${channel}`);
  return channel;
};

// Only the app's own window page gets the bridge
if (window.location.protocol === 'file:' && window.location.pathname.endsWith('/renderer/index.html')) {
  contextBridge.exposeInMainWorld('recon', {
    invoke: (channel, ...args) => ipcRenderer.invoke(check(INVOKE, channel), ...args),
    send: (channel, ...args) => ipcRenderer.send(check(SEND, channel), ...args),
    on: (channel, listener) => {
      // The real event is not passed on: it would hand over ipcRenderer itself
      ipcRenderer.on(check(RECEIVE, channel), (_event, ...args) => listener(null, ...args));
    }
  });
}
