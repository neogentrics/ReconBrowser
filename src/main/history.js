'use strict';

const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { fileURLToPath } = require('url');

const RECORDED_PROTOCOLS = new Set(['http:', 'https:', 'file:']);
// One-time tokens that Cloudflare's bot check adds to the address
const CHALLENGE_PARAM = /^__cf_chl/i;
// The same visit can be reported again while a person is completing a check
const CHALLENGE_WINDOW_MS = 5 * 60 * 1000;
const REPEAT_WINDOW_MS = 4000;
// A page sets its title shortly after it loads. Later changes are ignored.
const TITLE_WINDOW_MS = 30000;

const DAY_MS = 24 * 60 * 60 * 1000;

// What Settings > History can change. keepDays: 0 keeps for ever, -1 until the browser closes.
const DEFAULT_SETTINGS = {
  enabled: true,
  searches: true,
  keepDays: 0,
  maxEntries: 5000,
  exceptions: [],
  exit: { history: false, cookies: false, cache: false }
};
const KEEP_DAYS = [0, 365, 90, 30, 7, -1];
const MAX_ENTRIES = [1000, 5000, 20000, 50000];

/** A results page of a search engine the address bar uses. */
function isSearch(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (!url.searchParams.get('q')) return false;
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'duckduckgo.com' || host === 'search.brave.com' || host === 'startpage.com') return true;
  return (/^google\.[a-z.]+$/.test(host) || host === 'bing.com') && url.pathname === '/search';
}

/** A site as typed into the exceptions list, as a bare host name. */
function siteName(typed) {
  const text = String(typed || '').trim().toLowerCase();
  if (!text) return null;
  try {
    return new URL(text.includes('://') ? text : `https://${text}`).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

function cleanSettings(given = {}, base = DEFAULT_SETTINGS) {
  const bool = (value, was) => (typeof value === 'boolean' ? value : was);
  const exit = given.exit || {};
  return {
    enabled: bool(given.enabled, base.enabled),
    searches: bool(given.searches, base.searches),
    keepDays: KEEP_DAYS.includes(given.keepDays) ? given.keepDays : base.keepDays,
    maxEntries: MAX_ENTRIES.includes(given.maxEntries) ? given.maxEntries : base.maxEntries,
    exceptions: Array.isArray(given.exceptions) ? [...new Set(given.exceptions.map(siteName).filter(Boolean))] : [...base.exceptions],
    exit: {
      history: bool(exit.history, base.exit.history),
      cookies: bool(exit.cookies, base.exit.cookies),
      cache: bool(exit.cache, base.exit.cache)
    }
  };
}

const isInside = (file, dir) => {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

/**
 * What to record for an address: `{ url, challenge }`, or null when it is not a
 * visit worth keeping (the browser's own pages and files, and bot-check pages).
 * `challenge` means one-time tokens were taken out of the address.
 */
function recordableAddress(address, internalDirs = []) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!RECORDED_PROTOCOLS.has(url.protocol)) return null;

  if (url.protocol === 'file:') {
    let file;
    try {
      file = fileURLToPath(url);
    } catch {
      return { url: address, challenge: false };
    }
    return internalDirs.some(dir => isInside(file, dir)) ? null : { url: address, challenge: false };
  }

  if (url.pathname.startsWith('/cdn-cgi/challenge-platform/')) return null;
  if (/(^|\.)google\.[a-z.]+$/i.test(url.hostname) && url.pathname.startsWith('/sorry/')) return null;

  const parts = url.search.slice(1).split('&');
  const kept = parts.filter(part => !CHALLENGE_PARAM.test(part.split('=')[0]));
  if (!url.search || kept.length === parts.length) return { url: address, challenge: false };
  const hash = url.hash;
  url.hash = '';
  url.search = '';
  return { url: url.href + (kept.length ? `?${kept.join('&')}` : '') + hash, challenge: true };
}

class HistoryManager {
  /** `internalDirs` hold the browser's own pages and files, which are not history. */
  constructor({ internalDirs = [] } = {}) {
    this.internalDirs = internalDirs;
    this.historyPath = path.join(app.getPath('userData'), 'recon_history.json');
    this.settingsPath = path.join(app.getPath('userData'), 'recon_history_settings.json');
    this.settings = cleanSettings();
    try {
      this.settings = cleanSettings(JSON.parse(fs.readFileSync(this.settingsPath, 'utf8')));
    } catch {
      // None saved yet: everything as it was before there were settings
    }
    this.memoryCache = null;
    this.lastAdded = null;
    this.loadFailed = false;
  }

  getSettings() {
    return structuredClone(this.settings);
  }

  setSettings(patch = {}) {
    const next = cleanSettings({ ...this.settings, ...patch, exit: { ...this.settings.exit, ...patch.exit } }, this.settings);
    fs.writeFileSync(this.settingsPath, JSON.stringify(next, null, 2), 'utf8');
    this.settings = next;
    this.prune();
    return this.getSettings();
  }

  /** Removes what is older than the chosen time, and what is over the chosen number. */
  prune(now = Date.now()) {
    const all = this.load();
    if (this.loadFailed) return 0;
    const { keepDays, maxEntries } = this.settings;
    let kept = keepDays > 0 ? all.filter(item => item.timestamp >= now - keepDays * DAY_MS) : all;
    if (kept.length > maxEntries) kept = kept.slice(0, maxEntries);
    if (kept.length === all.length) return 0;
    this.save(kept);
    return all.length - kept.length;
  }

  /** Whether what is visited is still there after the browser closes. Tabs are only reopened when it is. */
  keepsBetweenRuns() {
    return this.settings.enabled && !this.clearsOnExit();
  }

  /**
   * An address as it may be kept to reopen next time, or null when History is set to leave
   * it out. The browser's own pages are kept, so a Start page or a viewer comes back.
   */
  keptAddress(address) {
    let url;
    try {
      url = new URL(address);
    } catch {
      return null;
    }
    if (url.protocol === 'recon-app:') {
      // A document another app sent is in memory only, so there is nothing to come back to
      if (url.pathname.startsWith('/received/')) return null;
      const inner = url.searchParams.get('url');
      return inner && !this.keptAddress(inner) ? null : address;
    }
    if (!['http:', 'https:', 'file:', 'ipfs:', 'ipns:', 'gemini:'].includes(url.protocol)) return null;
    if (!this.settings.searches && isSearch(address)) return null;
    const site = siteName(address);
    if (site && this.settings.exceptions.some(name => site === name || site.endsWith(`.${name}`))) return null;
    if (url.protocol === 'http:' || url.protocol === 'https:') return recordableAddress(address)?.url ?? null;
    return address;
  }

  /** Whether what is kept should go when the browser closes. */
  clearsOnExit() {
    return this.settings.exit.history || this.settings.keepDays === -1;
  }

  usage() {
    let bytes = 0;
    try {
      bytes = fs.statSync(this.historyPath).size;
    } catch {
      // Nothing saved yet
    }
    return { entries: this.load().length, bytes };
  }

  load() {
    if (this.memoryCache !== null) {
      return this.memoryCache;
    }

    if (!fs.existsSync(this.historyPath)) {
      this.memoryCache = [];
      return this.memoryCache;
    }

    try {
      const data = fs.readFileSync(this.historyPath, 'utf8');
      this.memoryCache = JSON.parse(data || '[]');
      if (!Array.isArray(this.memoryCache)) {
        this.memoryCache = [];
      }
    } catch (err) {
      console.error('[Recon History] Failed to parse history file:', err);
      this.memoryCache = [];
      this.loadFailed = true;
    }

    return this.memoryCache;
  }

  save(items) {
    this.memoryCache = items;
    try {
      const tempPath = `${this.historyPath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(items, null, 2), 'utf8');
      fs.renameSync(tempPath, this.historyPath);
      return true;
    } catch (err) {
      console.error('[Recon History] Failed to write history to disk:', err);
      return false;
    }
  }

  add({ url: address, title }) {
    if (!address || typeof address !== 'string') return null;
    const record = recordableAddress(address, this.internalDirs);
    if (!record) return null;
    const { url, challenge } = record;
    if (!this.settings.enabled) return null;
    if (!this.settings.searches && isSearch(url)) return null;
    const site = siteName(url);
    if (site && this.settings.exceptions.some(name => site === name || site.endsWith(`.${name}`))) return null;

    const cleanTitle = !title || title === address ? url : title;
    const now = Date.now();

    // Debounce repeats of the same visit, for longer while a bot check is under way
    const last = this.lastAdded;
    if (last && last.url === url) {
      const afterChallenge = challenge || last.challenge;
      if (now - last.time < (afterChallenge ? CHALLENGE_WINDOW_MS : REPEAT_WINDOW_MS)) {
        last.challenge = afterChallenge;
        if (afterChallenge) this.markVisitedNow(url, now);
        return null;
      }
    }

    const all = this.load();
    const entry = {
      id: `hist_${now}_${Math.random().toString(36).substr(2, 4)}`,
      url,
      title: cleanTitle,
      timestamp: now
    };

    all.unshift(entry);
    if (all.length > this.settings.maxEntries) {
      all.length = this.settings.maxEntries;
    }

    this.lastAdded = { url, time: now, challenge };
    this.save(all);
    return entry;
  }

  // The visit happens when the check is passed, and the real title follows that
  markVisitedNow(url, now) {
    const all = this.load();
    const entry = all.find(item => item.url === url);
    if (entry) {
      entry.timestamp = now;
      this.save(all);
    }
  }

  /** The page's own title arrives after the visit has been recorded. */
  setTitle(address, title) {
    const record = recordableAddress(address, this.internalDirs);
    if (!record || !title || title === address) return false;
    const all = this.load();
    const entry = all.find(item => item.url === record.url);
    if (!entry || entry.title === title || Date.now() - entry.timestamp > TITLE_WINDOW_MS) return false;
    entry.title = title;
    return this.save(all);
  }

  getAll() {
    return this.load();
  }

  /**
   * The sites the Start page shows: the ones visited last and the ones visited most. One tile for each site, which opens its home
   * page. Nothing at all while history is off, and searches are left out. Only addresses a person could have typed (http and https).
   */
  startTiles({ limit = 8 } = {}) {
    if (!this.settings.enabled) return { enabled: false, recent: [], top: [] };
    const sites = new Map();
    for (const visit of this.load()) {
      let url;
      try {
        url = new URL(visit.url);
      } catch {
        continue;
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      if (isSearch(visit.url)) continue;
      const host = url.hostname.replace(/^www\./, '');
      const site = sites.get(host) || { host, visits: 0, last: 0, url: `${url.origin}/`, title: '' };
      site.visits += 1;
      if (visit.timestamp >= site.last) {
        site.last = visit.timestamp;
        site.url = `${url.origin}/`;
        if (visit.title && !/^https?:\/\//.test(visit.title)) site.title = String(visit.title).slice(0, 80);
      }
      sites.set(host, site);
    }
    const tile = ({ host, url, title }) => ({ host, url, title: title || host });
    const all = [...sites.values()];
    const recent = all.sort((a, b) => b.last - a.last).slice(0, limit);
    const shown = new Set(recent.map(site => site.host));
    const top = all.filter(site => !shown.has(site.host)).sort((a, b) => b.visits - a.visits || b.last - a.last).slice(0, limit);
    return { enabled: true, recent: recent.map(tile), top: top.map(tile) };
  }

  /** Adds visits from a backup or another device. Nothing already here is changed. */
  merge(visits) {
    const all = this.load();
    if (this.loadFailed) {
      throw new Error('The history on this computer could not be read, so it was left as it is.');
    }
    const key = (v) => `${v.url}\n${v.timestamp}`;
    const have = new Set(all.map(key));
    const fresh = [];
    for (const visit of Array.isArray(visits) ? visits : []) {
      if (!visit || !Number.isFinite(visit.timestamp) || !recordableAddress(visit.url, this.internalDirs)) continue;
      if (have.has(key(visit))) continue;
      have.add(key(visit));
      fresh.push({
        id: visit.id || `hist_${visit.timestamp}_${Math.random().toString(36).substr(2, 4)}`,
        url: visit.url,
        title: visit.title || visit.url,
        timestamp: visit.timestamp
      });
    }
    if (fresh.length === 0) return { added: 0 };
    const combined = [...all, ...fresh].sort((a, b) => b.timestamp - a.timestamp).slice(0, this.settings.maxEntries);
    const kept = new Set(combined);
    if (!this.save(combined)) throw new Error('The history could not be saved.');
    return { added: fresh.filter(v => kept.has(v)).length };
  }

  search(query) {
    const all = this.load();
    if (!query || !query.trim()) return all;
    const q = query.toLowerCase().trim();
    return all.filter(item => 
      (item.title && item.title.toLowerCase().includes(q)) ||
      (item.url && item.url.toLowerCase().includes(q))
    );
  }

  getGroupedByDay(query = '') {
    const items = query ? this.search(query) : this.getAll();
    const groupsMap = new Map();

    const now = new Date();
    const todayStr = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStr = todayStr - (24 * 60 * 60 * 1000);

    for (const item of items) {
      const itemDate = new Date(item.timestamp);
      const dayStart = new Date(itemDate.getFullYear(), itemDate.getMonth(), itemDate.getDate()).getTime();

      let groupKey;
      let label;

      if (dayStart === todayStr) {
        groupKey = 'today';
        label = 'Today';
      } else if (dayStart === yesterdayStr) {
        groupKey = 'yesterday';
        label = 'Yesterday';
      } else {
        groupKey = String(dayStart);
        label = itemDate.toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        });
      }

      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, { key: groupKey, label, date: dayStart, items: [] });
      }
      groupsMap.get(groupKey).items.push(item);
    }

    // Return array sorted by date descending
    return Array.from(groupsMap.values()).sort((a, b) => b.date - a.date);
  }

  delete(id) {
    const all = this.load();
    const filtered = all.filter(item => item.id !== id);
    if (filtered.length !== all.length) {
      this.save(filtered);
      return true;
    }
    return false;
  }

  clear(range = 'all') {
    const spans = { '1h': 60 * 60 * 1000, '24h': DAY_MS, '7d': 7 * DAY_MS, '4w': 28 * DAY_MS };
    // A range that is not known deletes nothing. It must never come to mean all of it.
    if (range !== 'all' && !Object.hasOwn(spans, range)) throw new Error(`Unknown history range: ${range}`);
    const cutoff = Date.now() - spans[range];
    this.save(range === 'all' ? [] : this.load().filter(item => item.timestamp < cutoff));
    return true;
  }
}

module.exports = { HistoryManager, recordableAddress, isSearch, DEFAULT_SETTINGS };
