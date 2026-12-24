'use strict';

const path = require('path');
const fs = require('fs');
const { tableFile } = require('./table-page');
const { ORIGIN } = require('./app-pages');

// Files that can run code when opened. They are saved like any other, and the
// person says Keep before the browser will open one.
const RISKY = new Set(['.exe', '.msi', '.bat', '.cmd', '.com', '.ps1', '.scr', '.js', '.jse', '.vbs', '.vbe', '.wsf', '.hta', '.lnk', '.jar', '.dmg', '.pkg', '.app', '.appimage', '.deb', '.rpm', '.sh']);
const isRisky = (name) => RISKY.has(path.extname(String(name || '').replace(/[. ]+$/, '')).toLowerCase());

const RUNNING = new Set(['progressing', 'paused']);
const MOST_KEPT = 500;
const DEFAULT_SETTINGS = { folder: null, ask: false, alwaysShowButton: false };

/** `name`, or `name (1)`, `name (2)`... : the first that is neither a file nor promised to another download. */
function freePath(folder, name, taken = new Set(), exists = fs.existsSync) {
  const clean = path.basename(String(name || '')).replace(/^\.+$/, '') || 'download';
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  for (let n = 0; ; n++) {
    const candidate = path.join(folder, n ? `${stem} (${n})${ext}` : clean);
    if (!taken.has(candidate) && !exists(candidate)) return candidate;
  }
}

class DownloadManager {
  /**
   * `deps`: `dir` for the saved list and settings, `systemFolder()` for the computer's
   * Downloads folder, `changed()` called when the list changes, `unsafe(host)` for the
   * scam list, `remembers()` whether finished downloads may be written down, and `shell`.
   */
  constructor({ dir, systemFolder, changed = () => {}, unsafe = () => false, remembers = () => true, shell, now = Date.now }) {
    Object.assign(this, { systemFolder, changed, unsafe, remembers, shell, now });
    this.listPath = path.join(dir, 'recon_downloads.json');
    this.settingsPath = path.join(dir, 'recon_download_settings.json');
    this.settings = { ...DEFAULT_SETTINGS };
    try {
      this.settings = this.clean(JSON.parse(fs.readFileSync(this.settingsPath, 'utf8')));
    } catch {
      // None saved yet
    }
    this.records = [];
    try {
      const saved = JSON.parse(fs.readFileSync(this.listPath, 'utf8'));
      if (Array.isArray(saved)) this.records = saved.filter(r => r && r.id && !RUNNING.has(r.state));
    } catch {
      // None saved yet
    }
    this.live = new Map(); // id -> { item }, while it runs
    this.sessions = new Map(); // id -> the session it came through, so a retry takes the same route
    this.attached = new WeakSet();
    this.last = 0;
  }

  clean(given = {}, base = DEFAULT_SETTINGS) {
    return {
      folder: given.folder === null || (typeof given.folder === 'string' && path.isAbsolute(given.folder)) ? given.folder : base.folder,
      ask: typeof given.ask === 'boolean' ? given.ask : base.ask,
      alwaysShowButton: typeof given.alwaysShowButton === 'boolean' ? given.alwaysShowButton : base.alwaysShowButton
    };
  }

  folder() {
    const chosen = this.settings.folder;
    return chosen && fs.existsSync(chosen) ? chosen : this.systemFolder();
  }

  getSettings() {
    return { ...this.settings, folderShown: this.folder() };
  }

  setSettings(patch = {}) {
    this.settings = this.clean({ ...this.settings, ...patch }, this.settings);
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8');
    this.changed();
    return this.getSettings();
  }

  persist() {
    const keep = this.records.filter(r => !r.private && !RUNNING.has(r.state)).slice(0, MOST_KEPT);
    try {
      fs.writeFileSync(`${this.listPath}.tmp`, JSON.stringify(this.remembers() ? keep : [], null, 2), 'utf8');
      fs.renameSync(`${this.listPath}.tmp`, this.listPath);
    } catch (err) {
      console.error('[Downloads] The list could not be saved:', err.message);
    }
  }

  /** Takes over the downloads of one session. Safe to call again for the same one. */
  attach(ses) {
    if (this.attached.has(ses)) return;
    this.attached.add(ses);
    ses.on('will-download', (event, item, contents) => this.begin(ses, item, contents, event));
  }

  begin(ses, item, contents, event) {
    // A table file on this computer is shown, not copied into the downloads folder
    const shown = tableFile(item.getURL()) && contents && !contents.isDestroyed?.();
    if (shown) {
      const address = item.getURL();
      event?.preventDefault();
      setImmediate(() => { if (!contents.isDestroyed?.()) contents.loadURL(`${ORIGIN}/table?file=${encodeURIComponent(address)}`); });
      return;
    }
    const id = `dl_${this.now()}_${++this.last}`;
    const name = item.getFilename();
    if (this.settings.ask) {
      item.setSaveDialogOptions({ defaultPath: path.join(this.folder(), path.basename(name)) });
    } else {
      const taken = new Set(this.records.filter(r => RUNNING.has(r.state)).map(r => r.path));
      item.setSavePath(freePath(this.folder(), name, taken));
    }
    const url = item.getURL();
    let host = '';
    try { host = new URL(url).hostname; } catch {}
    const record = {
      id, url,
      path: item.getSavePath() || '',
      name: item.getSavePath() ? path.basename(item.getSavePath()) : name,
      total: item.getTotalBytes(), received: 0, speed: 0,
      state: 'progressing', startedAt: this.now(), seen: false,
      private: !ses.isPersistent(),
      owner: contents ? contents.id : null,
      unsafe: Boolean(host && this.unsafe(host)),
      kept: false
    };
    this.records.unshift(record);
    this.live.set(id, { item, at: record.startedAt, had: 0 });
    this.sessions.set(id, ses);

    item.on('updated', (_e, state) => {
      const live = this.live.get(id);
      if (!live) return;
      const now = this.now();
      record.received = item.getReceivedBytes();
      record.total = item.getTotalBytes();
      if (item.getSavePath()) {
        record.path = item.getSavePath();
        record.name = path.basename(record.path);
      }
      record.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      if (now - live.at >= 500) {
        record.speed = Math.max(0, Math.round((record.received - live.had) * 1000 / (now - live.at)));
        live.at = now;
        live.had = record.received;
        this.changed();
      }
    });
    item.once('done', (_e, state) => {
      record.received = item.getReceivedBytes();
      if (item.getSavePath()) {
        record.path = item.getSavePath();
        record.name = path.basename(record.path);
      }
      record.state = state; // completed, cancelled or interrupted
      record.speed = 0;
      record.seen = state === 'cancelled';
      this.live.delete(id);
      this.persist();
      this.changed();
    });
    this.changed();
  }

  /** How many would be stopped by quitting now. */
  running() {
    return this.records.filter(r => this.live.has(r.id) && r.state !== 'interrupted').length;
  }

  find(id) {
    return this.records.find(r => r.id === id);
  }

  /** What the window and the Downloads tab show. No paths or session details beyond what they draw. */
  list() {
    return this.records.map(r => ({
      id: r.id, name: r.name, url: r.url, total: r.total, received: r.received, speed: r.speed,
      state: r.state, startedAt: r.startedAt, seen: r.seen, private: Boolean(r.private), unsafe: r.unsafe,
      needsKeep: r.state === 'completed' && !r.kept && (isRisky(r.name) || r.unsafe),
      missing: r.state === 'completed' && !fs.existsSync(r.path),
      canRetry: r.state === 'interrupted' && this.sessions.has(r.id) && /^https?:/i.test(r.url)
    }));
  }

  async act(action, id) {
    if (action === 'seen') {
      for (const r of this.records) if (!RUNNING.has(r.state)) r.seen = true;
      this.persist();
      this.changed();
      return true;
    }
    if (action === 'clear') {
      this.records = this.records.filter(r => RUNNING.has(r.state));
      this.persist();
      this.changed();
      return true;
    }
    if (action === 'open-folder') return !(await this.shell.openPath(this.folder()));
    const record = this.find(id);
    if (!record) return false;
    const live = this.live.get(id);
    switch (action) {
      case 'pause': if (!live) return false; live.item.pause(); record.state = 'paused'; record.speed = 0; break;
      case 'resume': if (!live || !live.item.canResume()) return false; live.item.resume(); record.state = 'progressing'; break;
      case 'cancel': if (!live) return false; live.item.cancel(); return true;
      case 'retry': {
        if (live && record.state === 'interrupted' && live.item.canResume()) { live.item.resume(); record.state = 'progressing'; break; }
        const ses = this.sessions.get(id);
        if (live || !ses || record.state !== 'interrupted' || !/^https?:/i.test(record.url)) return false;
        this.records = this.records.filter(r => r.id !== id);
        this.sessions.delete(id);
        ses.downloadURL(record.url);
        break;
      }
      case 'keep': record.kept = true; record.seen = true; this.persist(); break;
      case 'delete':
        if (RUNNING.has(record.state) || record.state !== 'completed') return false;
        fs.rmSync(record.path, { force: true });
        this.records = this.records.filter(r => r.id !== id);
        this.persist();
        break;
      case 'open':
        if (record.state !== 'completed' || (!record.kept && (isRisky(record.name) || record.unsafe))) return false;
        return !(await this.shell.openPath(record.path));
      case 'show':
        if (record.state !== 'completed') return false;
        this.shell.showItemInFolder(record.path);
        return true;
      case 'remove':
        if (live) return false;
        this.records = this.records.filter(r => r.id !== id);
        this.persist();
        break;
      default: return false;
    }
    this.changed();
    return true;
  }

  /** A closed tab takes its private downloads off the list. The files stay where they were saved. */
  forget(contentsId) {
    const before = this.records.length;
    this.records = this.records.filter(r => !(r.private && r.owner === contentsId && !RUNNING.has(r.state)));
    for (const r of this.records) if (r.private && r.owner === contentsId) r.owner = null;
    if (this.records.length !== before) this.changed();
  }
}

module.exports = { DownloadManager, freePath, isRisky };
