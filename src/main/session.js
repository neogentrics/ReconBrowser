'use strict';

/**
 * Reopening tabs after the browser closes: what is kept, and when. Each tab's address,
 * title and place (container, workspace, pinned, muted); never anything a page holds.
 * Nothing is kept while the setting is off or History does not keep what is visited.
 * No Electron import, so it can be tested as it is.
 */
const fs = require('fs');

const MOST_TABS = 200; // in one window
const MOST_WINDOWS = 20;
// Private tabs are never kept, and Claude's tabs belong to the task that opened them
const NEVER_KEPT = new Set(['ephemeral', 'claude']);

const text = (value, most) => (typeof value === 'string' ? value.slice(0, most) : '');

class SessionStore {
  /**
   * `allowed()` says whether History keeps what is visited once the browser closes;
   * `address(url)` gives the address as it may be kept, or null to leave the tab out.
   */
  constructor({ file, allowed, address }) {
    this.file = file;
    this.allowed = allowed;
    this.address = address;
    this.reopen = true;
    this.quitting = false;
    this.started = false;
    this.live = new Map(); // window key -> what that window has open
    this.pending = []; // windows waiting to be opened again
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.reopen = saved.reopen !== false;
      this.pending = this.cleanWindows(saved.windows);
    } catch {
      // Nothing kept yet, or the file cannot be read: start with a new tab
    }
  }

  get keeping() {
    return this.reopen && Boolean(this.allowed());
  }

  cleanTabs(list) {
    if (!Array.isArray(list)) return [];
    const kept = [];
    for (const tab of list) {
      if (!tab || typeof tab.url !== 'string' || NEVER_KEPT.has(tab.containerId)) continue;
      const url = this.address(tab.url);
      if (!url) continue;
      kept.push({
        url,
        // A title can be the address itself, which may have had something taken out
        title: tab.title === tab.url ? url : text(tab.title, 300),
        containerId: text(tab.containerId, 100) || 'default',
        workspaceId: text(tab.workspaceId, 100) || 'default',
        pinned: tab.pinned === true,
        muted: tab.muted === true,
        active: tab.active === true
      });
      if (kept.length === MOST_TABS) break;
    }
    return kept;
  }

  cleanWindows(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, MOST_WINDOWS)
      .map(win => ({ bounds: win?.bounds || null, maximized: win?.maximized === true, tabs: this.cleanTabs(win?.tabs) }))
      .filter(win => win.tabs.length);
  }

  /** The browser has started for real (not a second launch that hands over and leaves): it may write. */
  start() {
    this.started = true;
    this.write();
  }

  /** The window that should be opened next to bring one back, or null. */
  get waiting() {
    return this.keeping ? this.pending[0] || null : null;
  }

  /** A window has been made. It takes the next one waiting, if any. */
  claim(key) {
    if (this.waiting) this.live.set(key, this.pending.shift());
  }

  /** The tabs this window is to open. */
  tabsFor(key) {
    return this.keeping ? this.live.get(key)?.tabs || [] : [];
  }

  update(key, tabs, place = {}) {
    this.live.set(key, { ...this.live.get(key), ...place, tabs: this.cleanTabs(tabs) });
    this.write();
  }

  place(key, place) {
    if (!this.live.has(key)) return;
    Object.assign(this.live.get(key), place);
    this.write();
  }

  /**
   * A window has closed. While the browser is quitting everything stays. A window closed
   * by itself is forgotten, unless it was the last one: that is how the browser is left.
   */
  closed(key, { last }) {
    if (this.quitting) return;
    const win = this.live.get(key);
    this.live.delete(key);
    if (last) this.pending = win?.tabs?.length ? [win] : [];
    this.write();
  }

  setReopen(on) {
    this.reopen = on === true;
    this.refresh();
    return this.reopen;
  }

  /** After the setting or the History settings change: forget at once what may not be kept. */
  refresh() {
    if (!this.keeping) this.pending = [];
    this.write();
  }

  write() {
    if (!this.started) return;
    const windows = this.keeping ? [...this.live.values(), ...this.pending].filter(win => win.tabs?.length) : [];
    const data = JSON.stringify({ version: 1, reopen: this.reopen, windows });
    if (data === this.written) return;
    try {
      fs.writeFileSync(`${this.file}.tmp`, data, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(`${this.file}.tmp`, this.file);
      this.written = data;
    } catch (err) {
      console.warn('[Recon Session] The open tabs could not be kept:', err.message);
    }
  }
}

module.exports = { SessionStore, MOST_TABS, MOST_WINDOWS };
