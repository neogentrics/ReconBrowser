// Claude link in the window: the Share button, the marks on shared tabs, the
// "connected" pill and the settings panel. Loaded as a plain script before
// renderer.js, which creates it. What may be shared is decided by the main
// process; this file only asks and shows. Names and titles go in as text.
(function (root) {
  const CONTAINER = {
    id: 'claude',
    name: 'Claude',
    icon: '🔗',
    color: '#14b8a6',
    hint: 'Claude container: it starts signed in to nothing. Anything you sign in to here can be read by connected programs. It is emptied when you quit.'
  };
  const PARTITION = 'recon_local_control'; // in memory only

  /** The Share button for a tab in this state. */
  function shareButton(share) {
    if (share?.state === 'paused') {
      return { text: '⏸ Share again', className: 'paused', title: 'Sharing paused because the tab went to another site. Click to share this site.' };
    }
    if (share) return { text: '◉ Shared', className: 'shared', title: 'Connected programs can read this tab. Click to stop sharing.' };
    return { text: 'Share tab', className: '', title: 'Share this tab (Claude link): connected programs can read it' };
  }

  const MARKS = { shared: ['◉', 'Shared with Claude link'], asleep: ['◉', 'Shared with Claude link (asleep)'], paused: ['⏸', 'Sharing paused: the tab went to another site'] };

  /**
   * The toolbar pill, or null to hide it. It is kept short so the address bar
   * keeps its room; who is connected is in the tooltip.
   */
  function pill(state) {
    if (!state?.enabled) return null;
    const shared = state.shared.filter(s => s.state !== 'paused').length;
    const connected = state.connected.length > 0;
    if (!connected && !shared) return null;
    const tabs = `${shared} ${shared === 1 ? 'tab' : 'tabs'} shared`;
    return {
      text: connected ? `● ${shared} shared` : `○ ${shared} shared`,
      title: `Claude link: ${tabs}. ${connected ? `Connected: ${state.connected.join(', ')}.` : 'No program is connected.'}`
    };
  }

  const REFUSED = 'Claude tabs can’t open addresses on this computer or your local network.';

  /** What turning it on will ask for. */
  const turnOnNote = (check) => (check === 'windows'
    ? 'Turning it on asks for your Windows PIN or password. Turning it off asks nothing.'
    : 'Turning it on asks you to confirm. There is no password check on this system.');

  const when = (at) => (at ? new Date(at).toLocaleString() : 'never');

  /**
   * @param {object} o
   * @param {object} o.bridge       window.recon
   * @param {Document} o.document
   * @param {Map} o.tabs            renderer.js's tabs
   * @param {() => number} o.activeTabId
   * @param {() => void} o.openClaudeTab
   * @param {(id: number) => void} o.closeTab
   * @param {(tab: object, failure: {url: string, reason: string, detail: string}) => void} o.showRefused
   * @param {(message: string) => void} o.toast
   */
  function createLocalControlUI({ bridge, document, tabs, activeTabId, openClaudeTab, closeTab, showRefused, toast }) {
    const byId = (id) => document.getElementById(id);
    let state = { enabled: false, connected: [], tabs: [], shared: [], connections: [], keysKept: true };

    const make = (tag, props = {}, ...children) => {
      const el = document.createElement(tag);
      Object.assign(el, props);
      el.append(...children);
      return el;
    };

    const shareOf = (tabId) => state.tabs.find(t => t.tabId === tabId) || null;

    function contentsIdOf(tab) {
      try {
        return tab.webviewEl.getWebContentsId();
      } catch {
        return null; // not ready yet
      }
    }

    function renderToolbar() {
      const button = byId('btn-share-tab');
      button.hidden = !state.enabled;
      const look = shareButton(shareOf(activeTabId()));
      button.textContent = look.text;
      button.title = look.title;
      button.className = `share-tab-btn ${look.className}`.trim();
      const shown = pill(state);
      byId('local-control-pill').hidden = !shown;
      byId('local-control-pill-text').textContent = shown?.text || '';
      byId('local-control-pill').title = shown?.title || '';
    }

    function markTabs() {
      for (const [id, tab] of tabs) {
        const title = tab.tabEl.querySelector('.tab-title');
        let mark = tab.tabEl.querySelector('.tab-share-mark');
        const share = state.enabled ? shareOf(id) : null;
        if (!share) {
          mark?.remove();
          continue;
        }
        if (!mark) {
          mark = make('span', { className: 'tab-share-mark' });
          title.before(mark);
        }
        const [symbol, label] = MARKS[share.state];
        mark.textContent = symbol;
        mark.title = label;
        mark.classList.toggle('paused', share.state === 'paused');
      }
    }

    function renderConnections() {
      const list = byId('local-control-connections');
      list.replaceChildren(...state.connections.map((c) => {
        const revoke = make('button', { className: 'btn-subtle tb-btn', textContent: 'Revoke', type: 'button' });
        revoke.addEventListener('click', () => bridge.invoke('local-control:revoke', c.id));
        return make('div', { className: 'lc-row' },
          make('div', { className: 'lc-row-main' },
            make('strong', { textContent: c.name }),
            make('small', { textContent: `Read only · added ${when(c.created)} · last used ${when(c.lastUsed)}` })),
          revoke);
      }));
      if (!state.connections.length) {
        list.append(make('small', { className: 'lc-empty', textContent: 'No connections yet. Add one for each program that may connect.' }));
      }
      byId('local-control-no-store').hidden = state.keysKept;
    }

    function renderShared() {
      const list = byId('local-control-shared');
      list.replaceChildren(...state.shared.map((s) => make('div', { className: 'lc-row' },
        make('div', { className: 'lc-row-main' },
          make('strong', { textContent: s.title || s.site || 'New Claude tab' }),
          make('small', {
            textContent: [s.site, s.kind === 'claude' ? 'Claude container' : 'shared by you',
              s.here ? 'this window' : 'another window', s.state === 'shared' ? null : s.state].filter(Boolean).join(' · ')
          })))));
      if (!state.shared.length) {
        list.append(make('small', { className: 'lc-empty', textContent: 'Nothing is shared. Connected programs can’t see your other tabs.' }));
      }
      byId('btn-local-control-stop-sharing').disabled = !state.shared.length && !state.connected.length;
    }

    function render() {
      renderToolbar();
      markTabs();
      byId('toggle-local-control').checked = state.enabled;
      byId('toggle-local-control').disabled = Boolean(state.asking);
      byId('local-control-check-note').textContent = turnOnNote(state.check);
      byId('local-control-error').hidden = !state.error;
      byId('local-control-error').textContent = state.error || '';
      byId('local-control-on').hidden = !state.enabled;
      byId('local-control-install-note').hidden = !state.installNote;
      byId('local-control-install-note').textContent = state.installNote || '';
      if (!state.enabled) hideNewKey();
      renderConnections();
      renderShared();
    }

    function apply(next) {
      const was = state.enabled;
      state = next;
      // Turned off: the Claude container is emptied, so its tabs close
      if (was && !state.enabled) {
        for (const [id, tab] of [...tabs]) {
          if (tab.containerId === CONTAINER.id) closeTab(id);
        }
      }
      render();
      if (byId('panel-claudelink').classList.contains('active')) loadActivity();
    }

    async function toggleShare() {
      const id = activeTabId();
      const tab = tabs.get(id);
      if (!tab) return;
      if (!state.enabled) return toast('Turn on Claude link in Settings first.');
      const share = shareOf(id);
      if (share && share.state !== 'paused') {
        await bridge.invoke('local-control:unshare', id);
        return toast('Stopped sharing this tab');
      }
      const result = await bridge.invoke('local-control:share', { tabId: id, contentsId: contentsIdOf(tab) });
      if (result.ok) toast('This tab is shared until you stop, close it, or it goes to another site');
      else if (result.message) toast(result.message, 5000);
    }

    // ------------------------------------------------------------ Settings

    function hideNewKey() {
      const box = byId('local-control-new-key');
      box.hidden = true;
      box.replaceChildren(); // the key doesn't stay in the page
    }

    function copyBlock(label, value) {
      const copy = make('button', { className: 'btn-subtle tb-btn', textContent: 'Copy', type: 'button' });
      copy.addEventListener('click', () => {
        bridge.send('copy-to-clipboard', value);
        toast('Copied');
      });
      return make('div', { className: 'lc-copy' },
        make('div', { className: 'lc-copy-head' }, make('span', { textContent: label }), copy),
        make('pre', { textContent: value }));
    }

    function showNewKey({ name, key, keysKept, setup }) {
      const done = make('button', { className: 'btn-primary big-btn', textContent: 'Done, hide the key', type: 'button' });
      done.addEventListener('click', hideNewKey);
      const box = byId('local-control-new-key');
      box.replaceChildren(
        make('strong', { textContent: `Key for “${name}”. Copy it now: it isn’t shown again.` }),
        copyBlock('Key', key),
        make('small', { textContent: 'These commands need Node.js installed (tested with versions 24 and 26). Without it they fail with “node” not found, and nothing connects.' }),
        copyBlock('1. Save the key (run this, then paste the key when asked)', setup.link),
        copyBlock('2a. Claude Code', setup.claudeCode),
        copyBlock(`2b. Or Claude Desktop: add this to ${setup.claudeDesktopFile}, then quit Claude Desktop completely and reopen it`, setup.claudeDesktop),
        make('small', { textContent: 'If Claude Desktop can’t find node, replace "node" with its full path.' }),
        copyBlock('2c. Or use the terminal tool', setup.terminal),
        make('small', { textContent: keysKept ? '' : 'This computer has no safe key store, so this key stops working when you quit.' }),
        done);
      box.hidden = false;
    }

    async function addConnection() {
      const input = byId('input-local-control-name');
      const result = await bridge.invoke('local-control:add-connection', input.value);
      if (!result.ok) return toast(result.message);
      input.value = '';
      showNewKey(result);
    }

    async function loadActivity() {
      const entries = await bridge.invoke('local-control:activity');
      const rows = entries.map((e) => make('tr', { className: e.result === 'refused' ? 'refused' : '' },
        make('td', { textContent: when(e.at) }),
        make('td', { textContent: e.connection || '' }),
        make('td', { textContent: e.action || '' }),
        make('td', { textContent: e.target || '' }),
        make('td', { textContent: e.result === 'refused' ? `refused: ${e.reason || ''}` : e.result || '' })));
      byId('local-control-activity').replaceChildren(...rows);
      byId('local-control-activity-empty').hidden = rows.length > 0;
    }

    // ------------------------------------------------------------ Tabs

    const hooks = {
      /** Each web view, including the new one of a woken tab. */
      wire(tab, webview) {
        webview.addEventListener('dom-ready', () => {
          const contentsId = contentsIdOf(tab);
          if (!contentsId) return;
          if (tab.shareWasAsleep) {
            tab.shareWasAsleep = false;
            bridge.send('local-control:tab-awake', { tabId: tab.id, contentsId });
          } else if (tab.containerId === CONTAINER.id && !tab.claudeAdded) {
            tab.claudeAdded = true;
            bridge.send('local-control:claude-tab', { tabId: tab.id, contentsId });
          }
        });
      },
      tabShown(tabId) {
        bridge.send('local-control:active-tab', { tabId });
        renderToolbar();
      },
      /** Why a closed Claude tab can't be brought back now, or null. */
      reopenProblem(containerId) {
        if (containerId !== CONTAINER.id || state.enabled) return null;
        return 'Claude link is off, so that Claude tab was not reopened';
      },
      /** Called before the web view is removed. */
      tabAsleep(tab) {
        tab.shareWasAsleep = true;
        bridge.send('local-control:tab-asleep', { tabId: tab.id });
      },
      tabClosed(tabId) {
        bridge.send('local-control:tab-closed', { tabId });
      },
      markTabs
    };

    byId('btn-share-tab').addEventListener('click', toggleShare);
    byId('settings-modal').addEventListener('close', hideNewKey);
    byId('btn-local-control-pill-stop').addEventListener('click', () => bridge.invoke('local-control:stop-all'));
    byId('btn-local-control-stop-sharing').addEventListener('click', () => bridge.invoke('local-control:stop-all'));
    byId('btn-local-control-claude-tab').addEventListener('click', () => openClaudeTab());
    byId('toggle-local-control').addEventListener('change', async (e) => {
      const wanted = e.target.checked;
      // It shows on only once the main process says so
      e.target.checked = state.enabled;
      e.target.disabled = true;
      try {
        apply(await bridge.invoke('local-control:set-enabled', wanted));
      } finally {
        e.target.disabled = Boolean(state.asking);
      }
    });
    byId('btn-local-control-add').addEventListener('click', addConnection);
    byId('input-local-control-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') addConnection(); });
    byId('btn-local-control-activity-refresh').addEventListener('click', loadActivity);
    byId('btn-local-control-activity-clear').addEventListener('click', async () => {
      await bridge.invoke('local-control:clear-activity');
      loadActivity();
    });

    bridge.on('local-control-changed', (_event, next) => apply(next));
    bridge.on('local-control-refused', (_event, { contentsId, url }) => {
      const tab = [...tabs.values()].find(t => t.webviewEl && contentsIdOf(t) === contentsId);
      if (tab) showRefused(tab, { url, reason: REFUSED, detail: 'Refused by Claude link' });
    });
    bridge.on('menu-share-tab', toggleShare);
    bridge.on('menu-new-claude-tab', () => { if (state.enabled) openClaudeTab(); });
    bridge.invoke('local-control:get').then(apply);

    return {
      ...hooks,
      async openSettings() {
        apply(await bridge.invoke('local-control:get'));
        loadActivity();
      },
      closeSettings: hideNewKey
    };
  }

  const api = { createLocalControlUI, shareButton, pill, turnOnNote, CONTAINER, PARTITION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.localControlUI = api;
})(globalThis);
